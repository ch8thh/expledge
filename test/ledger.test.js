import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import gatewayWorker from '../workers/api.js';
import { proxy as vercelProxy } from '../lib/vercel-proxy.js';
import { DatabaseSync } from 'node:sqlite';
import { onRequestPost } from '../functions/api/ledger.js';
import { onRequestPost as pairShortcut } from '../functions/api/auth/shortcut.js';
import { onRequestPost as endSession } from '../functions/api/auth/session.js';
import { onRequestPost as passwordAuth } from '../functions/api/auth/password.js';
import { onRequestPost as eraseAccount } from '../functions/api/auth/account.js';
import { onRequestPost as restoreLedger } from '../functions/api/auth/restore.js';
import { suggestCategories } from '../functions/categorization.js';
import { apply, categorize, defaults, fingerprint, merchantName, parseShortcut, transactionTime, compareTransactions, balancePinHash, validBalancePin } from '../src/domain.js';
import { metrics, monthEnd } from '../src/finance.js';
import { detect, mergeStatement, prepareImport, readStatement, statementDate } from '../src/importer.js';

const timestamp = '2026-11-02T10:00:00.000Z';
const entry = (text, id = 'expense-01', time = timestamp) => parseShortcut(text, id, time, []);
const data = (transactions = [], settings = {}) => ({ transactions, settings: { ...defaults, ...settings }, rules: [] });

test('statement import rejects files over 10 MB before reading them', async () => {
  for (const name of ['statement.csv', 'statement.xlsx']) {
    const file = { name, size: 10 * 1024 * 1024 + 1, text() { throw Error('must not read'); }, arrayBuffer() { throw Error('must not read'); } };
    await assert.rejects(readStatement(file), /too large/i);
  }
});

test('shorthand, INR splits, credits, and Indian calendar date', () => {
  for (const [line, type, category] of [['150 f lunch','debit','Food'],['400 p','debit','Petrol'],['120 t auto','debit','Travel'],['250','debit','Uncategorized'],['+5000 pocket money','credit','Uncategorized'],['5000 c','credit','Uncategorized']]) {
    const row = entry(line);
    assert.equal(row.type, type);
    assert.equal(row.category, category);
  }
  const split = entry('1200/4 f dinner', 'entry-split', '2026-11-01T20:01:00.000Z');
  assert.equal(split.date, '2026-11-02');
  assert.equal(split.myShareAmount, 300);
  assert.throws(() => entry('+500/2'), /Invalid/);
});

test('built-in rules categorize canteens and separate related merchant brands', () => {
  for (const narration of ['Campus Canteen', 'UPI/782345999021/collegecanteen2211@oksbi', 'DMART CANTEEN', 'Campus Cafeteria']) {
    assert.equal(categorize(narration, []).category, 'Food');
  }
  assert.equal(categorize('Campus Canteen', [{ keyword: 'Campus', category: 'Travel' }]).category, 'Travel');
  assert.equal(categorize('swiggy instamart', []).category, 'Groceries');
  assert.equal(categorize('Amazon Prime Video', []).category, 'Entertainment');
  assert.equal(categorize('Jio BP fuel', []).category, 'Petrol');
  assert.equal(categorize('UPI/merchant@jio', []).category, 'Uncategorized');
  assert.equal(categorize('Airtel recharge', []).category, 'Bills & Subscriptions');
  assert.equal(categorize('Croma', []).category, 'Shopping');
  assert.equal(categorize('Ixigo', []).category, 'Travel');
});

test('UPI merchant cleaning, rule precedence and retroactive triage', () => {
  assert.equal(merchantName('UPI/4123894712/ZOMATO LIMITED/paytmqr2810@paytm/HDFC0000123'), 'Zomato Limited');
  assert.equal(categorize('SWIGGY INSTAMART', []).category, 'Groceries');
  const row = entry('120 unknown mess');
  const result = apply(data([row]), { rule: { keyword: 'unknown mess', category: 'Food', cleanMerchantName: 'Campus Mess' } });
  assert.equal(result.transactions[0].merchant, 'Campus Mess');
  assert.equal(result.transactions[0].category, 'Food');
});

test('calibrated cash balance, unpaid split, outlier and recurring forecast', () => {
  const split = entry('1200/4 f sam');
  const credit = entry('+900 sam', 'credit-sam', '2026-11-03T10:00:00.000Z');
  const oneOff = { ...entry('1000', 'one-off'), isOutlier: true };
  const settings = { baseBalance: 5000, lastCalibratedDate: '2026-11-01', monthlyBudget: 4000, recurringTemplates: [{ name: 'Spotify', day: 20, amount: 100 }] };
  const before = metrics(data([split, oneOff], settings), '2026-11-05');
  assert.equal(before.balance, 2800);
  assert.equal(before.pending, 900);
  assert.equal(before.spent, 1300);
  assert.equal(before.forecast, 2900);
  assert.equal(before.timeline.at(-1).projected, before.forecast);
  const result = apply(data([split, oneOff], settings), { rows: [credit], newCredits: [credit] });
  const after = metrics(result, '2026-11-05');
  assert.equal(after.balance, 3700);
  assert.equal(after.pending, 0);
  assert.equal(after.spent, before.spent);
});

test('overlapping statements, latest balance, and adjacent-day reconciliation', () => {
  const old = entry('1200/4 f dinner');
  const raw = [['Statement'],['Date','Narration','Withdrawal Amt.','Deposit Amt.','Closing Balance'],
    ['03-Nov-26','UPI/4123894712/ZOMATO LIMITED/a@paytm','1,200.50','','4,100.50'],
    ['04-11-2026','POCKET MONEY','','700','4,800.50']];
  const { mapping, line, bank } = detect(raw);
  assert.equal(bank, 'HDFC');
  assert.equal(statementDate('31/02/2026'), '');
  const review = prepareImport(raw, line, mapping, data([old]), false);
  assert.equal(review.latest.closing, 4800.50);
  assert.equal(review.rows[0].candidates[0].id, old.id);
  const merged = mergeStatement(review.rows[0].row, old);
  assert.equal(merged.id, old.id);
  assert.equal(merged.date, '2026-11-03');
  assert.equal(merged.myShareAmount, 300);
  assert.equal(merged.hash, fingerprint(review.rows[0].row));
  assert.equal(prepareImport(raw, line, mapping, data([merged]), false).duplicates, 1);
});

test('imports transactions on their statement dates, preferring transaction date over value date', () => {
  const rows = [
    ['Value Date', 'Transaction Date', 'Narration', 'Debit'],
    ['2026-01-04', 'Nov 30, 2025', 'Cafe', '150'],
    ['2026-01-05', '2025-12-31T23:50:00-05:00', 'Train', '250'],
    ['2026-01-06', '02/01/2026 09:30', 'Shop', '300'],
    ['2026-01-07', '31/02/2026', 'Invalid date', '400']
  ];
  const { mapping, line } = detect(rows);
  const review = prepareImport(rows, line, mapping, data(), false, new Date('2026-11-29T12:00:00Z'));
  assert.deepEqual(review.rows.map(item => item.row.date), ['2025-11-30', '2025-12-31', '2026-01-02']);
  assert.equal(review.invalid, 1);
  assert.deepEqual(review.rows.map(item => item.row.time), [null, '23:50', '09:30']);
  assert.equal(transactionTime({ timestamp, date: '2026-11-02', source: 'statement' }), '');
  assert.equal(transactionTime(entry('150 f lunch')), '15:30');
  assert.equal(transactionTime({ timestamp, date: '2026-11-02', source: 'manual' }), '15:30');
  assert.equal(transactionTime({ timestamp, date: '2026-11-01', source: 'manual' }), '');
  assert.deepEqual([{ ...entry('10'), time: '01:05' }, { ...entry('10'), time: '16:00' }]
    .sort(compareTransactions).map(row => row.time), ['16:00', '01:05']);
  assert.equal(monthEnd('2024-02'), '2024-02-29');
  assert.equal(monthEnd('2026-11'), '2026-11-30');
  const splitColumns = [['Transaction Date', 'Transaction Time', 'Narration', 'Debit'], ['02/01/2026', '12:05 AM', 'Shop', '300']];
  assert.equal(prepareImport(splitColumns, 0, detect(splitColumns).mapping, data(), false).rows[0].row.time, '00:05');
  assert.equal(review.latest.date, '2026-01-02');
  assert.equal(metrics(data(review.rows.map(item => item.row)), '2025-12-31').spent, 250);
  assert.equal(statementDate('02/01/2026', { monthFirst: true }), '2026-02-01');
  assert.equal(statementDate(45000.8, { spreadsheet: true }), '2023-03-15');
  assert.equal(statementDate(45000, { spreadsheet: true, date1904: true }), '2027-03-16');
  assert.equal(statementDate(60, { spreadsheet: true }), '');
});

test('parses CSV files and XLSX worksheet dates on-device', async () => {
  const csv = new File(['Date,Narration,Debit,Credit\n02/11/2026,Lunch,150,'], 'sample.csv');
  assert.equal((await readStatement(csv))[0].rows[1][2], '150');
  const xlsx = await import('xlsx');
  const book = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([['Date'],[new Date(2026,10,2)]]), 'Bank');
  const file = new File([xlsx.write(book, { bookType:'xlsx', type:'array' })], 'sample.xlsx');
  assert.equal(statementDate((await readStatement(file))[0].rows[1][0]), '2026-11-02');
  const serialBook = xlsx.utils.book_new();
  serialBook.Workbook = { WBProps: { date1904: true } };
  xlsx.utils.book_append_sheet(serialBook, xlsx.utils.aoa_to_sheet([['Date'], [45000]]), 'Bank');
  const [sheet] = await readStatement(new File([xlsx.write(serialBook, { bookType:'xlsx', type:'array' })], 'Serial.xlsx'));
  assert.equal(sheet.date1904, true);
  assert.equal(statementDate(sheet.rows[1][0], { ...sheet, spreadsheet: true }), '2027-03-16');
});

test('Gemini receives a cleaned merchant and respects existing rules and allowed categories', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (_, request) => {
      const payload = JSON.parse(request.body);
      const input = JSON.parse(payload.contents[0].parts[0].text);
      assert.deepEqual(input.merchants, [{ index: 1, name: 'Alpha Clinic' }, { index: 2, name: 'Mystery Shop' }]);
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ suggestions: [
        { index: 0, category: 'Healthcare' }, { index: 1, category: 'Healthcare' }, { index: 2, category: 'Invented' }
      ] }) }] } }] });
    };
    assert.deepEqual(await suggestCategories({ GEMINI_API_KEY: 'local-test' }, ['Food', 'Healthcare', 'Uncategorized'], [],
      ['Zomato', 'Alpha Clinic #984037 customer@example.net', 'Mystery Shop']), ['Food', 'Healthcare', 'Uncategorized']);
  } finally { globalThis.fetch = original; }
});

test('D1 isolates accounts, pairs Shortcuts once, and safely replays overlapping writes', async () => {
  const sqlite = new DatabaseSync(':memory:');
  for (const name of ['0001_ledger.sql', '0002_accounts.sql', '0003_password_accounts.sql', '0004_bank_alerts.sql']) {
    sqlite.exec(await readFile(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  }
  const db = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      const bind = (...args) => ({ execute: () => /^SELECT/.test(sql.trim())
        ? { results: statement.all(...args) }
        : { meta: statement.run(...args) } });
      return { ...bind(), bind: (...args) => ({
        ...bind(...args), first: async () => statement.get(...args) ?? null,
        run: async () => ({ meta: statement.run(...args) })
      }) };
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    }
  };
  const env = { LEDGER_DB: db, LEDGER_OWNER_CLAIM_CODE: 'c'.repeat(64) };
  const password = 'correct horse battery staple';
  const authenticate = async (action, username, input = password) => {
    const response = await passwordAuth({ request: new Request('https://example.com/api/auth/password', {
      method: 'POST', headers: { Origin: 'https://example.com' },
      body: JSON.stringify({ action, username, password: input })
    }), env });
    return { ...await response.json(), status: response.status,
      token: /__Host-ledger_session=([a-f0-9]{64})/.exec(response.headers.get('Set-Cookie') || '')?.[1] };
  };
  const first = await authenticate('signup', 'First');
  const second = await authenticate('signup', 'Second');
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  const accountId = first.account.id;
  const otherId = second.account.id;
  assert.equal((await authenticate('signup', 'FIRST')).status, 409);
  assert.equal((await authenticate('login', 'first', 'a completely wrong password')).status, 401);
  const firstLogin = await authenticate('login', 'FIRST');
  assert.equal(firstLogin.status, 200);
  assert.equal(firstLogin.account.id, accountId);
  const firstSession = firstLogin.token;
  const secondSession = second.token;
  const post = async (handler, body, token = firstSession, origin = 'https://example.com') => {
    const response = await handler({
      request: new Request('https://example.com/api/ledger', {
        method: 'POST', headers: { Origin: origin, Cookie: '__Host-ledger_session=' + token },
        body: JSON.stringify({ accountId, ...body })
      }),
      env
    });
    return response.json();
  };
  assert.equal((await post(pairShortcut, { action: 'status' })).state, 'disconnected');
  assert.equal((await post(pairShortcut, { action: 'status', accountId: otherId })).ok, false);
  const expired = await post(pairShortcut, { action: 'create' });
  assert.equal((await post(pairShortcut, { action: 'status' })).state, 'pending');
  sqlite.prepare("UPDATE ledger_credentials SET expires = 1 WHERE account_id = ? AND kind = 'pair'").run(accountId);
  assert.equal((await post(pairShortcut, { action: 'redeem', code: expired.code }, '')).ok, false);
  assert.equal((await post(pairShortcut, { action: 'status' })).state, 'disconnected');
  const previous = await post(pairShortcut, { action: 'create' });
  assert.equal((await post(pairShortcut, { action: 'create' })).ok, false);
  assert.ok((await post(pairShortcut, { action: 'cancel' })).ok);
  assert.equal((await post(pairShortcut, { action: 'redeem', code: previous.code }, '')).ok, false);
  const simultaneous = await Promise.all([post(pairShortcut, { action: 'create' }), post(pairShortcut, { action: 'create' })]);
  assert.equal(simultaneous.filter(result => result.ok).length, 1);
  const pair = simultaneous.find(result => result.ok);
  assert.ok(pair.expiresAt > Math.floor(Date.now() / 1000));
  const attempts = await Promise.all([post(pairShortcut, { action: 'redeem', code: pair.code }, ''), post(pairShortcut, { action: 'redeem', code: pair.code }, '')]);
  assert.equal(attempts.filter(result => result.ok).length, 1);
  const paired = attempts.find(result => result.ok);
  const connectedStatus = await post(pairShortcut, { action: 'status' });
  assert.equal(connectedStatus.state, 'connected');
  assert.equal('token' in connectedStatus, false);
  sqlite.prepare("INSERT INTO ledger_credentials (digest, account_id, kind, expires) VALUES (?, ?, 'shortcut', ?)")
    .run('legacy-credential', accountId, Math.floor(Date.now() / 1000) + 600);
  assert.equal((await post(pairShortcut, { action: 'status' })).connections, 2);
  assert.equal((await post(pairShortcut, { action: 'create' })).ok, false);
  sqlite.prepare("DELETE FROM ledger_credentials WHERE digest = ?").run('legacy-credential');
  assert.equal((await post(pairShortcut, { action: 'status', accountId: otherId }, secondSession)).state, 'disconnected');
  assert.equal((await post(pairShortcut, { action: 'create' })).ok, false);
  const relogin = await authenticate('login', 'first');
  assert.equal((await post(pairShortcut, { action: 'status' }, relogin.token)).state, 'connected');
  assert.ok(paired.ok);
  assert.equal((await post(pairShortcut, { action: 'redeem', code: pair.code }, '')).ok, false);
  assert.equal((await post(onRequestPost, { action: 'read', token: paired.token }, '')).ok, false);
  assert.equal((await post(onRequestPost, { action: 'read' }, firstSession, 'https://other.example')).ok, false);
  assert.equal((await post(onRequestPost, { action: 'read' }, secondSession)).ok, false);
  const request = body => post(onRequestPost, { token: paired.token, ...body });
  try {
    // The Vercel gateway must preserve sessions and account isolation without exposing the Worker.
    const publicOrigin = 'https://expledge.vercel.app';
    const workerOrigin = 'https://expledge-api.example.workers.dev';
    const gatewaySecret = 'a'.repeat(64);
    const gatewayEnv = { ...env, EXPLEDGE_GATEWAY_SECRET: gatewaySecret, EXPLEDGE_PUBLIC_ORIGIN: publicOrigin };
    const proxyEnv = { EXPLEDGE_GATEWAY_SECRET: gatewaySecret, EXPLEDGE_PUBLIC_ORIGIN: publicOrigin, EXPLEDGE_API_ORIGIN: workerOrigin };
    const throughGateway = (path, body, cookie = '', origin = publicOrigin) => vercelProxy(new Request(publicOrigin + path, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie, 'x-vercel-forwarded-for': '203.0.113.7', 'cf-connecting-ip': '192.0.2.4' },
      body: JSON.stringify(body)
    }), proxyEnv, (url, options) => gatewayWorker.fetch(new Request(url, options), gatewayEnv));
    assert.equal((await gatewayWorker.fetch(new Request(workerOrigin + '/api/auth/session'), gatewayEnv)).status, 404);
    const gatewayLogin = await throughGateway('/api/auth/password', { action: 'login', username: 'first', password });
    assert.equal(gatewayLogin.status, 200);
    const gatewayCookie = gatewayLogin.headers.get('set-cookie')?.split(';')[0];
    assert.ok(gatewayCookie?.startsWith('__Host-ledger_session='));
    const gatewayRead = await throughGateway('/api/ledger', { action: 'read', accountId }, gatewayCookie);
    assert.ok((await gatewayRead.json()).ok);
    const crossAccount = await throughGateway('/api/ledger', { action: 'read', accountId: otherId }, gatewayCookie);
    assert.equal(crossAccount.status, 409);
    const crossOrigin = await throughGateway('/api/ledger', { action: 'read', accountId }, gatewayCookie, 'https://attacker.example');
    assert.equal(crossOrigin.status, 403);
    const noSecret = await vercelProxy(new Request(publicOrigin + '/api/auth/session', { headers: { 'x-vercel-forwarded-for': '203.0.113.7' } }), { ...proxyEnv, EXPLEDGE_GATEWAY_SECRET: '' });
    assert.equal(noSecret.status, 503);
    assert.equal((await request({ action: 'shortcut', token: 'wrong' })).ok, false);
    assert.deepEqual((await request({ action: 'read' })).data, data());
    const batch = { action: 'shortcutBatch', queue: 'first-item|' + timestamp + '|1200/4 f dinner\nsecond-item|' + timestamp + '|+500 pocket money' };
    const browser = { action: 'mutate', operation: { rows: [entry('200 f lunch', 'browser-item')], settings: { monthlyBudget: 4000 } } };
    const [shortcut, update] = await Promise.all([request(batch), request(browser)]);
    assert.equal(shortcut.accepted, 2);
    assert.equal(update.ok, true);
    assert.equal((await request(batch)).accepted, 0);
    assert.equal((await request(browser)).ok, true);
    const saved = (await request({ action: 'read' })).data;
    assert.equal(saved.transactions.length, 3);
    assert.equal(saved.settings.monthlyBudget, 4000);
    assert.equal(saved.transactions.find(row => row.id === 'first-item').myShareAmount, 300);
    const remove = { action: 'mutate', operation: { deleteExpense: 'first-item' } };
    assert.equal((await request(remove)).data.transactions.length, 2);
    assert.equal((await request(remove)).data.transactions.length, 2);
    assert.equal((await request(batch)).accepted, 0);
    assert.equal((await request({ action: 'mutate', operation: { rows: [saved.transactions.find(row => row.id === 'first-item')] } })).data.transactions.length, 2);
    assert.equal((await request({ action: 'mutate', operation: { deleteExpense: 'second-item' } })).data.transactions.length, 2);
    assert.equal((await request({ action: 'mutate', operation: { deleteTransaction: 'second-item' } })).data.transactions.length, 1);
    const transfer = { ...entry('200', 'transfer-item'), type: 'self_transfer' };
    await request({ action: 'mutate', operation: { rows: [transfer] } });
    const removed = await request({ action: 'mutate', operation: { deleteTransaction: transfer.id } });
    assert.ok(!removed.data.transactions.some(row => row.id === transfer.id));
    const createCategory = name => request({ action: 'mutate', operation: { addCategory: name } });
    const [health, books] = await Promise.all([createCategory(' Healthcare '), createCategory('Books')]);
    assert.ok(health.ok && books.ok);
    assert.deepEqual(new Set((await createCategory('healthcare')).data.settings.customCategories),
      new Set(['Healthcare', 'Books']));
    assert.equal((await createCategory('!!!')).ok, false);
    const custom = await request({
      action: 'mutate',
      operation: {
        rows: [{ ...entry('250', 'custom-item'), category: 'healthcare' }],
        rule: { keyword: 'clinic', category: 'healthcare', cleanMerchantName: 'Clinic' },
        settings: { categoryBudgets: { healthcare: 1000 } }
      }
    });
    assert.equal(custom.data.transactions.find(row => row.id === 'custom-item').category, 'Healthcare');
    assert.equal(custom.data.rules[0].category, 'Healthcare');
    assert.equal(custom.data.settings.categoryBudgets.Healthcare, 1000);
    await request({ action: 'shortcut', id: 'clinic-item', timestamp, line: '100 clinic' });
    assert.equal((await request({ action: 'read' })).data.transactions.find(row => row.id === 'clinic-item').category, 'Healthcare');
    const legacyEntry = { ...entry('125', 'legacy-bank-entry'), source: 'gmail' };
    sqlite.prepare('INSERT INTO ledger_account_transactions (account_id, id, body) VALUES (?, ?, ?)')
      .run(accountId, legacyEntry.id, JSON.stringify(legacyEntry));
    sqlite.prepare(`INSERT INTO ledger_gmail (account_id, connection_id, mailbox_id, refresh_token, senders, since)
      VALUES (?, 'connection', 'mailbox', 'old-token', '[]', 0)`).run(accountId);
    sqlite.prepare(`INSERT INTO ledger_bank_alerts (account_id, id, entry, created)
      VALUES (?, 'pending-alert', '{}', 0)`).run(accountId);
    sqlite.exec(await readFile(new URL('../migrations/0005_remove_bank_alerts.sql', import.meta.url), 'utf8'));
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name IN ('ledger_gmail', 'ledger_bank_alerts')").get().count, 0);
    assert.deepEqual((await request({ action: 'read' })).data.transactions.find(row => row.id === legacyEntry.id), legacyEntry);
    assert.deepEqual((await post(onRequestPost, { action: 'read', accountId: otherId }, secondSession)).data, data());
    assert.equal(validBalancePin('0123'), true);
    assert.equal(validBalancePin('123'), false);
    const salt = crypto.randomUUID();
    const balancePin = { salt, hash: await balancePinHash('0123', salt) };
    assert.notEqual(await balancePinHash('2211', salt), balancePin.hash);
    const setPin = pin => request({ action: 'mutate', operation: { settings: { balancePin: pin } } });
    assert.equal((await setPin('0123')).ok, false);
    assert.ok((await setPin(balancePin)).ok);
    assert.deepEqual((await request({ action: 'read' })).data.settings.balancePin, balancePin);
    assert.equal((await post(onRequestPost, { action: 'read', accountId: otherId }, secondSession)).data.settings.balancePin, undefined);
    const picker = await post(onRequestPost, { action: 'shortcutCategories', token: paired.token }, '');
    assert.ok(picker.categoryPicker.includes(picker.addCategoryOption));
    assert.ok(picker.categories.includes('Healthcare'));
    assert.equal((await post(onRequestPost, { action: 'shortcutCategories', token: firstSession }, '')).ok, false);
    const v2 = fields => 'v2:' + Buffer.from(JSON.stringify({ timestamp, ...fields })).toString('base64');
    const structuredQueue = {
      action: 'shortcutBatch',
      queue: [
        'legacy-mixed-item|' + timestamp + '|20 f lunch',
        v2({ id: 'structured-1', amount: 46.25, category: ' Campus meals ', createCategory: 1, note: 'Lunch | वडा\nसांभर' }),
        v2({ id: 'structured-2', amount: 10, category: 'campus meals' })
      ].join('\n')
    };
    const structuredResult = await request(structuredQueue);
    assert.equal(structuredResult.accepted, 3);
    assert.ok(structuredResult.categories.includes('Campus meals'));
    assert.equal((await request(structuredQueue)).accepted, 0);
    const entries = (await request({ action: 'read' })).data.transactions;
    assert.equal(entries.find(row => row.id === 'structured-1').rawNarration, 'Lunch | वडा\nसांभर');
    assert.equal(entries.find(row => row.id === 'structured-2').rawNarration, '');
    assert.equal(entries.find(row => row.id === 'structured-2').category, 'Campus meals');
    assert.equal((await request({ action: 'shortcutBatch', queue: v2({ id: 'invalid-amount', amount: '20', category: 'Food' }) })).ok, false);
    assert.equal((await request({
      action: 'shortcutBatch',
      queue: v2({ id: 'try-create-category', amount: 15, category: 'Aborted category', createCategory: true }) + '\n' +
        v2({ id: 'invalid-category', amount: 15, category: 'Unknown custom category' })
    })).ok, false);
    assert.ok(!(await request({ action: 'shortcutCategories' })).categories.includes('Aborted category'));
    const deletedHealth = await request({ action: 'mutate', operation: { deleteCategory: 'healthcare' } });
    assert.ok(deletedHealth.ok);
    assert.equal(deletedHealth.data.transactions.find(row => row.id === 'custom-item').category, 'Uncategorized');
    assert.equal(deletedHealth.data.transactions.find(row => row.id === 'clinic-item').category, 'Uncategorized');
    assert.ok(!deletedHealth.data.rules.some(rule => rule.category === 'Healthcare'));
    assert.equal(deletedHealth.data.settings.categoryBudgets.Healthcare, undefined);
    assert.ok(!(await request({ action: 'shortcutCategories' })).categories.includes('Healthcare'));
    assert.ok((await createCategory('Healthcare')).data.settings.customCategories.includes('Healthcare'));
    assert.equal((await request({ action: 'mutate', operation: { deleteCategory: 'Uncategorized' } })).ok, false);
    const deletedFood = await request({ action: 'mutate', operation: { deleteCategory: 'Food' } });
    assert.ok(deletedFood.ok);
    assert.ok(!(await request({ action: 'shortcutCategories' })).categories.includes('Food'));
    await request({ action: 'shortcut', id: 'food-deleted', timestamp, line: '100 f lunch' });
    assert.equal((await request({ action: 'read' })).data.transactions.find(row => row.id === 'food-deleted').category, 'Uncategorized');
    assert.ok((await createCategory('food')).ok);
    assert.ok((await request({ action: 'shortcutCategories' })).categories.includes('Food'));
    assert.equal((await post(pairShortcut, { action: 'revoke', accountId: otherId })).ok, false);
    assert.ok((await post(pairShortcut, { action: 'revoke' })).ok);
    assert.equal((await request(batch)).ok, false);
    assert.equal((await post(pairShortcut, { action: 'status' })).state, 'disconnected');
    const again = await post(pairShortcut, { action: 'create' });
    const redemption = await Promise.all([post(pairShortcut, { action: 'redeem', code: again.code }, ''), post(pairShortcut, { action: 'redeem', code: again.code }, '')]);
    assert.equal(redemption.filter(result => result.ok).length, 1);
    assert.equal((await post(pairShortcut, { action: 'status' })).connections, 1);
    assert.ok((await post(pairShortcut, { action: 'revoke' })).ok);
    assert.ok((await post(endSession, {})).ok);
    assert.equal((await request({ action: 'read' })).ok, false);

    sqlite.prepare('UPDATE ledger_state SET settings = ? WHERE id = 1').run('{"monthlyBudget":2300}');
    sqlite.prepare('INSERT INTO ledger_transactions VALUES (?, ?)').run('legacy-item', JSON.stringify(entry('300', 'legacy-item')));
    const owner = await authenticate('signup', 'owner');
    const restore = (code, id = owner.account.id, token = owner.token) => post(restoreLedger, { accountId: id, code }, token);
    assert.equal((await restore('wrong')).ok, undefined);
    assert.ok((await restore(env.LEDGER_OWNER_CLAIM_CODE)).ok);
    assert.equal((await restore(env.LEDGER_OWNER_CLAIM_CODE, otherId, secondSession)).ok, undefined);
    const restored = await post(onRequestPost, { action: 'read', accountId: owner.account.id }, owner.token);
    assert.equal(restored.data.settings.monthlyBudget, 2300);
    assert.equal(restored.data.transactions[0].id, 'legacy-item');
    assert.equal((await post(eraseAccount, { accountId: owner.account.id, password: 'a completely wrong password' }, owner.token)).ok, false);
    assert.ok((await post(eraseAccount, { accountId: owner.account.id, password }, owner.token)).ok);
    assert.equal((await authenticate('login', 'owner')).status, 401);
    assert.equal((await post(onRequestPost, { action: 'read', accountId: owner.account.id }, owner.token)).ok, false);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM ledger_account_transactions WHERE account_id = ?').get(owner.account.id).count, 0);
    assert.equal(sqlite.prepare('SELECT email FROM ledger_accounts WHERE id = ?').get(owner.account.id).email, '');
    assert.equal((await restore(env.LEDGER_OWNER_CLAIM_CODE, otherId, secondSession)).ok, undefined);
    assert.ok((await post(eraseAccount, { accountId: otherId, password }, secondSession)).ok);
    assert.equal(sqlite.prepare('SELECT id FROM ledger_accounts WHERE id = ?').get(otherId), undefined);
    for (let attempt = 0; attempt < 8; attempt++) await authenticate('login', 'first', 'a completely wrong password');
    assert.equal((await authenticate('login', 'first', 'a completely wrong password')).status, 429);
  } finally {
    sqlite.close();
  }
});
