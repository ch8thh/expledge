import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { onRequestPost } from '../functions/api/ledger.js';
import { onRequestPost as pairShortcut } from '../functions/api/auth/shortcut.js';
import { onRequestPost as endSession } from '../functions/api/auth/session.js';
import { onRequestGet as startLogin } from '../functions/api/auth/login.js';
import { onRequestGet as finishLogin } from '../functions/api/auth/callback.js';
import { digest, openAccount, seconds } from '../functions/auth.js';
import { apply, categorize, defaults, fingerprint, merchantName, parseShortcut, transactionTime, compareTransactions } from '../src/domain.js';
import { metrics, monthEnd } from '../src/finance.js';
import { detect, mergeStatement, prepareImport, readStatement, statementDate } from '../src/importer.js';

const timestamp = '2026-11-02T10:00:00.000Z';
const entry = (text, id = 'expense-01', time = timestamp) => parseShortcut(text, id, time, []);
const data = (transactions = [], settings = {}) => ({ transactions, settings: { ...defaults, ...settings }, rules: [] });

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

test('D1 isolates accounts, pairs Shortcuts once, and safely replays overlapping writes', async () => {
  const sqlite = new DatabaseSync(':memory:');
  for (const name of ['0001_ledger.sql', '0002_accounts.sql']) {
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
  const env = { LEDGER_DB: db, LEDGER_ORIGIN: 'https://example.com', GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret' };
  const accountId = await openAccount(db, { sub: 'first', email: 'first@example.com' });
  const otherId = await openAccount(db, { sub: 'second', email: 'second@example.com' });
  const firstSession = 'a'.repeat(64);
  const secondSession = 'b'.repeat(64);
  for (const [token, id] of [[firstSession, accountId], [secondSession, otherId]]) {
    sqlite.prepare("INSERT INTO ledger_credentials VALUES (?, ?, 'session', ?)").run(await digest(token), id, seconds() + 60);
  }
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
  const pair = await post(pairShortcut, { action: 'create' });
  const paired = await post(pairShortcut, { action: 'redeem', code: pair.code }, '');
  assert.ok(paired.ok);
  assert.equal((await post(pairShortcut, { action: 'redeem', code: pair.code }, '')).ok, false);
  assert.equal((await post(onRequestPost, { action: 'read', token: paired.token }, '')).ok, false);
  assert.equal((await post(onRequestPost, { action: 'read' }, firstSession, 'https://other.example')).ok, false);
  assert.equal((await post(onRequestPost, { action: 'read' }, secondSession)).ok, false);
  const request = body => post(onRequestPost, { token: paired.token, ...body });
  try {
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
    assert.deepEqual((await post(onRequestPost, { action: 'read', accountId: otherId }, secondSession)).data, data());
    assert.ok((await post(pairShortcut, { action: 'revoke' })).ok);
    assert.equal((await request(batch)).ok, false);
    assert.ok((await post(endSession, {})).ok);
    assert.equal((await request({ action: 'read' })).ok, false);

    sqlite.prepare('UPDATE ledger_state SET settings = ? WHERE id = 1').run('{"monthlyBudget":2300}');
    sqlite.prepare('INSERT INTO ledger_transactions VALUES (?, ?)').run('legacy-item', JSON.stringify(entry('300', 'legacy-item')));
    const ownerId = await openAccount(db, { sub: 'owner', email: 'owner@example.com' }, 'owner@example.com');
    const ownerState = sqlite.prepare('SELECT settings FROM ledger_accounts WHERE id = ?').get(ownerId);
    assert.equal(JSON.parse(ownerState.settings).monthlyBudget, 2300);
    await openAccount(db, { sub: 'owner', email: 'owner@example.com' }, 'owner@example.com');
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM ledger_account_transactions WHERE account_id = ?').get(ownerId).total, 1);

    const login = await startLogin({ request: new Request(env.LEDGER_ORIGIN + '/api/auth/login'), env });
    const google = new URL(login.headers.get('Location'));
    assert.equal(google.hostname, 'accounts.google.com');
    assert.equal(google.searchParams.get('code_challenge_method'), 'S256');
    assert.match(login.headers.get('Set-Cookie'), /Secure; HttpOnly; SameSite=Lax/);
    const badCallback = await finishLogin({ request: new Request(env.LEDGER_ORIGIN + '/api/auth/callback?state=wrong&code=test'), env });
    assert.equal(badCallback.headers.get('Location'), '/?sign_in=failed&reason=session');
    const oauthCookie = login.headers.get('Set-Cookie').split(';')[0];
    const originalFetch = globalThis.fetch;
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]) };
    const key = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
    const jwk = { ...await crypto.subtle.exportKey('jwk', key.publicKey), kid: 'test-key', use: 'sig', alg: 'RS256' };
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const makeToken = async (override = {}) => {
      const parts = encode({ alg: 'RS256', kid: jwk.kid }) + '.' + encode({
        iss: 'https://accounts.google.com', aud: env.GOOGLE_CLIENT_ID, exp: seconds() + 60,
        nonce: google.searchParams.get('nonce'), sub: 'callback-account',
        email: 'callback@example.com', email_verified: 'true', ...override
      });
      const signature = await crypto.subtle.sign(algorithm.name, key.privateKey, new TextEncoder().encode(parts));
      return parts + '.' + Buffer.from(signature).toString('base64url');
    };
    try {
      let token = await makeToken();
      globalThis.fetch = async (url, options) => {
        if (url === 'https://oauth2.googleapis.com/token') {
          const body = new URLSearchParams(options.body);
          assert.equal(body.get('code'), 'test-code');
          assert.match(body.get('code_verifier'), /^[a-f0-9]{64}$/);
          return Response.json({ id_token: token });
        }
        assert.equal(url, 'https://www.googleapis.com/oauth2/v3/certs');
        return Response.json({ keys: [jwk] });
      };
      const callbackUrl = env.LEDGER_ORIGIN + '/api/auth/callback?code=test-code&state=' + google.searchParams.get('state');
      const callbackRequest = () => new Request(callbackUrl, { headers: { Cookie: oauthCookie } });
      const callback = await finishLogin({ request: callbackRequest(), env });
      assert.equal(callback.headers.get('Location'), '/');
      const issued = /__Host-ledger_session=([a-f0-9]{64})/.exec(callback.headers.get('Set-Cookie'))[1];
      const account = await post(onRequestPost, { action: 'read', accountId: 'google:callback-account' }, issued);
      assert.deepEqual(account.data, data());
      for (const claims of [{ nonce: 'wrong' }, { aud: 'wrong-client' }, { email_verified: false }, { exp: 0 }]) {
        token = await makeToken(claims);
        const rejected = await finishLogin({ request: callbackRequest(), env });
        assert.equal(rejected.headers.get('Location'), '/?sign_in=failed&reason=profile');
      }
      const [header, payload, signature] = (await makeToken()).split('.');
      token = [header, payload, (signature[0] === 'a' ? 'b' : 'a') + signature.slice(1)].join('.');
      const tampered = await finishLogin({ request: callbackRequest(), env });
      assert.equal(tampered.headers.get('Location'), '/?sign_in=failed&reason=profile');
      globalThis.fetch = async () => Response.json({ error: 'invalid_grant', error_description: 'Missing code verifier.' }, { status: 400 });
      const rejected = await finishLogin({ request: callbackRequest(), env });
      assert.equal(rejected.headers.get('Location'), '/?sign_in=failed&reason=verification');
    } finally {
      globalThis.fetch = originalFetch;
    }

  } finally {
    sqlite.close();
  }
});
