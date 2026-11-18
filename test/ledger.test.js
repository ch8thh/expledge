import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { apply, categorize, defaults, fingerprint, merchantName, parseShortcut } from '../src/domain.js';
import { metrics } from '../src/finance.js';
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
  assert.equal(merged.myShareAmount, 300);
  assert.equal(merged.hash, fingerprint(review.rows[0].row));
  assert.equal(prepareImport(raw, line, mapping, data([merged]), false).duplicates, 1);
});

test('parses CSV files and XLSX worksheet dates on-device', async () => {
  const csv = new File(['Date,Narration,Debit,Credit\n02/11/2026,Lunch,150,'], 'sample.csv');
  assert.equal((await readStatement(csv))[0].rows[1][2], '150');
  const xlsx = await import('xlsx');
  const book = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([['Date'],[new Date(2026,10,2)]]), 'Bank');
  const file = new File([xlsx.write(book, { bookType:'xlsx', type:'array' })], 'sample.xlsx');
  assert.equal(statementDate((await readStatement(file))[0].rows[1][0]), '2026-11-02');
});

test('Apps Script replays a Shortcut batch without duplicating acknowledged entries', async () => {
  const code = await readFile(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
  const sandbox = vm.createContext({
    Utilities: { formatDate: date => date.toISOString().slice(0,10) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'key' }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { openById: () => ({ getSheetByName: name => name }), flush() {} },
    ContentService: { createTextOutput: json => ({ setMimeType: () => JSON.parse(json) }), MimeType: { JSON: 'json' } },
    persisted: data()
  });
  vm.runInContext(code + '\nreadData = () => persisted; writeRows = (tab, fields, rows) => { persisted.transactions = rows; };', sandbox);
  const request = (body) => sandbox.doPost({ postData: { contents: JSON.stringify(body) } });
  const batch = { action:'shortcutBatch', key:'key', queue:'first-item|' + timestamp + '|1200/4 f dinner\nsecond-item|' + timestamp + '|+500 pocket money' };
  assert.equal(request({ ...batch, key: 'wrong' }).ok, false);
  assert.equal(request(batch).accepted, 2);
  assert.equal(request(batch).accepted, 0);
  assert.equal(sandbox.persisted.transactions.length, 2);
});
