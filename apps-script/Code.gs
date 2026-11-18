const categories = ['Food', 'Travel', 'Petrol', 'Shopping', 'Bills & Subscriptions', 'Entertainment', 'Groceries', 'Uncategorized'];
const defaults = { monthlyBudget: 0, categoryBudgets: {}, baseBalance: 0, lastCalibratedDate: '', recurringTemplates: [] };
const builtin = [
  ['Groceries', 'BLINKIT|ZEPTO|INSTAMART|BIGBASKET|DMART|RELIANCE SMART|SUPERMARKET'],
  ['Food', 'SWIGGY|ZOMATO|DOMINOS|KFC|MCDONALDS|BURGER KING|STARBUCKS|CAFE|RESTAURANT|BAKERY|CANTEEN|EATCLUB|BOX8'],
  ['Petrol', 'HPCL|BPCL|IOCL|SHELL|NAYARA|PETROL|FUEL|SERVICE STATION|INDIAN OIL|BHARAT PETROLEUM|HINDUSTAN PETROLEUM'],
  ['Travel', 'UBER|OLA|RAPIDO|NAMMA YATRI|IRCTC|BMTC|BMRCL|METRO|REDBUS|KSRTC|MAKEMYTRIP|INDIGO|FASTAG'],
  ['Entertainment', 'BOOKMYSHOW|PVR|INOX|NETFLIX|SPOTIFY|YOUTUBE|APPLE|PRIME'],
  ['Shopping', 'AMAZON|FLIPKART|MYNTRA|AJIO|DECATHLON'],
  ['Bills & Subscriptions', 'AIRTEL|JIO|VI|BESCOM|ACT FIBRENET']
];
const normalize = value => String(value ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}@]+/gu, ' ').trim();
const round = n => Math.round(n * 100) / 100;
const today = (date = new Date()) => Utilities.formatDate(date, "Asia/Kolkata", "yyyy-MM-dd");
function merchantName(raw) {
  const clean = String(raw).replace(/[\w.+-]+@[\w.-]+/g, '').replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/gi, '')
    .replace(/(\w)-(?=\d{6,})|(\d)-(?=[A-Za-z])/g, (_, word, digit) => (word || digit) + '/').split(/[\/|]+|\s+-\s+/)
    .map(part => part.replace(/\b\d{6,}\b/g, '').replace(/^\s*(?:UPI|IMPS|NEFT|RTGS)(?:\s+|[-:]+|$)/i, '').trim())
    .filter(part => part && !/^(?:p2[am]|dr|cr|upi|imps|neft|rtgs|payment|paid|transfer|\d+|[-\s]+)$/i.test(part));
  return (clean[0] || 'Unknown merchant').replace(/\b[A-Z]{2,}\b/g, word => word[0] + word.slice(1).toLowerCase());
}
function categorize(raw, rules) {
  const normalized = ' ' + normalize(raw) + ' ';
  const matches = word => normalize(word) && normalized.includes(' ' + normalize(word) + ' ');
  const rule = rules.find(row => matches(row.keyword));
  const match = builtin.find(([, words]) => words.split('|').some(matches));
  return { category: rule?.category || match?.[0] || 'Uncategorized', merchant: rule?.cleanMerchantName || merchantName(raw) };
}
function fingerprint(row) {
  // The canonical tuple avoids collisions from short integer hashes.
  return JSON.stringify([row.date, round(row.amount), normalize(row.rawNarration), row.type === 'self_transfer' ? '' : row.type]);
}
const spend = row => row.type === 'debit' ? (row.myShareAmount ?? row.amount) : 0;
const flow = row => row.type === 'debit' ? -row.amount : row.type === 'credit' ? row.amount : 0;
function afterCalibration(row, checkpoint) {
  if (!checkpoint) return true;
  const [date, cutoff] = checkpoint.split('|');
  return row.date > date || (row.date === date && Boolean(cutoff) && row.timestamp > cutoff && row.source !== 'statement');
}
function parseShortcut(line, id, timestamp, rules, dateOverride) {
  const match = /^([+]?)(\d+(?:\.\d{1,2})?)(?:\/(\d+))?(?:\s+(.*))?$/.exec(String(line).trim());
  if (!match) throw new Error('Use shorthand such as 150 f lunch or +5000 pocket money.');
  const [, plus, number, divisor, tail = ''] = match;
  const aliases = { f:'Food', p:'Petrol', t:'Travel', g:'Groceries', s:'Shopping', b:'Bills & Subscriptions', e:'Entertainment' };
  const [first, ...rest] = tail.trim().split(/\s+/);
  const code = first.toLowerCase();
  const type = plus || code === 'c' ? 'credit' : 'debit';
  const amount = Number(number);
  if (!Number.isFinite(amount) || amount <= 0 || (divisor && (Number(divisor) < 2 || !Number.isSafeInteger(Number(divisor)) || type === 'credit'))) throw new Error('Invalid amount or split count.');
  const alias = Object.prototype.hasOwnProperty.call(aliases, code) ? aliases[code] : '';
  const note = (alias || code === 'c' ? rest.join(' ') : tail).trim();
  const classified = categorize(note, rules);
  const row = { id, timestamp, date: dateOverride || today(new Date(timestamp)), type, amount,
    myShareAmount: divisor ? round(amount / Number(divisor)) : null, category: alias && type === 'debit' ? alias : classified.category,
    merchant: note ? classified.merchant : type === 'credit' ? 'Money in' : alias || 'Unknown merchant',
    rawNarration: note || line, source: 'shortcut', isOutlier: false, isPendingSplit: Boolean(divisor) && round(amount / Number(divisor)) < amount };
  row.hash = fingerprint(row);
  return row;
}
function apply(data, operation) {
  const rows = new Map(data.transactions.map(row => [row.id, row]));
  let settings = data.settings;
  let rules = data.rules;
  if (operation.rule) {
    const rule = operation.rule;
    const keyword = normalize(rule.keyword);
    rules = [rule, ...rules.filter(item => normalize(item.keyword) !== keyword)];
    for (const row of rows.values()) {
      if (row.category !== 'Uncategorized') continue;
      if ((' ' + normalize(row.rawNarration + ' ' + row.merchant) + ' ').includes(' ' + keyword + ' ')) rows.set(row.id, { ...row, category: rule.category, merchant: rule.cleanMerchantName || row.merchant });
    }
  }
  if (operation.removeRule) rules = rules.filter(rule => normalize(rule.keyword) !== normalize(operation.removeRule));
  const known = new Set([...rows.values()].filter(row => row.source === 'statement').map(row => row.hash));
  for (const row of operation.rows || []) {
    if (operation.import && known.has(row.hash)) continue;
    rows.set(row.id, { ...row });
    if (row.source === 'statement') known.add(row.hash);
  }
  if (operation.settings) settings = { ...settings, ...operation.settings };
  if (operation.checkpoint && operation.checkpoint.lastCalibratedDate >= (settings.lastCalibratedDate || '')) {
    settings = { ...settings, ...operation.checkpoint };
  }
  for (const credit of operation.newCredits || []) {
    const matches = [...rows.values()].filter(row => row.isPendingSplit && row.type === 'debit'
      && row.date <= credit.date && round(row.amount - spend(row)) === credit.amount
      && normalize(row.merchant) !== 'unknown merchant' && normalize(row.merchant) === normalize(credit.merchant));
    if (matches.length === 1) rows.set(matches[0].id, { ...matches[0], isPendingSplit: false });
  }
  return { transactions: [...rows.values()], rules, settings };
}

const TX = 'id timestamp date type amount myShareAmount category merchant rawNarration source isOutlier isPendingSplit hash'.split(' ');
const RULE = ['keyword', 'category', 'cleanMerchantName'];
const SETTINGS = Object.keys(defaults);
const props = () => PropertiesService.getScriptProperties();

/** Run once from the editor of a script bound to your private spreadsheet. */
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book) throw new Error('Open Apps Script from the spreadsheet Extensions menu.');
  book.setSpreadsheetTimeZone('Asia/Kolkata');
  for (const [name, fields] of [['Transactions', TX], ['Rules', RULE], ['Settings', SETTINGS]]) {
    const tab = book.getSheetByName(name) || book.insertSheet(name);
    if (!tab.getLastRow()) {
      tab.appendRow(fields);
      tab.setFrozenRows(1);
    }
    if (name === 'Settings' && tab.getLastRow() === 1) writeRows(tab, fields, [defaults]);
  }
  props().setProperty('SHEET_ID', book.getId());
  if (!props().getProperty('API_KEY')) props().setProperty('API_KEY', Utilities.getUuid() + Utilities.getUuid());
}

function reply(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}
function doGet(e) {
  const params = e && e.parameter || {};
  if (!params.action) return reply({ ok: true, service: 'Expense Tracker', message: 'Use authenticated POST to read or write data.' });
  // Apple Shortcuts can only send simple requests, so accept the same actions as GET query parameters.
  return doPost({ postData: { contents: JSON.stringify(params) } });
}
function doPost(e) {
  let request;
  try { request = JSON.parse(e.postData.contents); }
  catch (_) { return reply({ ok: false, error: 'Expected JSON.' }); }
  const key = props().getProperty('API_KEY');
  if (!key || !request || request.key !== key) return reply({ ok: false, error: 'Invalid tracker key.' });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return reply({ ok: false, retry: true, error: 'Tracker busy. Try again.' });
  try {
    const book = SpreadsheetApp.openById(props().getProperty('SHEET_ID'));
    const data = readData(book);
    if (request.action === 'read') return reply({ ok: true, data });
    let operation;
    if (request.action === 'shortcut' || request.action === 'shortcutBatch') {
      const entries = request.action === 'shortcut' ? [request] : parseOutbox(request.queue);
      const ids = new Set(data.transactions.map(row => row.id));
      const rows = [];
      for (const entry of entries) {
        if (!/^[\w-]{8,100}$/.test(entry.id || '')) throw new Error('A stable entry ID is required.');
        if (ids.has(entry.id)) continue;
        const time = new Date(entry.timestamp || new Date());
        const row = parseShortcut(entry.line, entry.id, time.toISOString(), data.rules);
        rows.push(row);
        ids.add(entry.id);
      }
      operation = { rows, newCredits: rows.filter(row => row.type === 'credit') };
    } else if (request.action === 'mutate') {
      operation = request.operation;
      if (!operation || typeof operation !== 'object') throw new Error('Missing update.');
      for (const row of operation.rows || []) validateRow(row);
      if (operation.rule && (!normalize(operation.rule.keyword) || !categories.includes(operation.rule.category))) throw new Error('Invalid rule.');
      operation.newCredits = (operation.rows || []).filter(row => row.type === 'credit' && !data.transactions.some(old => old.id === row.id || (row.source === 'statement' && old.hash === row.hash)));
    } else throw new Error('Unknown operation.');
    const updated = apply(data, operation);
    if (operation.settings || operation.checkpoint) writeRows(book.getSheetByName('Settings'), SETTINGS, [updated.settings]);
    if (operation.rule || operation.removeRule) writeRows(book.getSheetByName('Rules'), RULE, updated.rules);
    if (operation.rule || operation.rows?.length) writeRows(book.getSheetByName('Transactions'), TX, updated.transactions);
    SpreadsheetApp.flush();
    return reply(request.action === 'mutate' ? { ok: true, data: updated } : { ok: true, accepted: operation.rows.length });
  } catch (error) {
    return reply({ ok: false, error: error.message });
  } finally {
    lock.releaseLock();
  }
}

function parseOutbox(queue) {
  if (typeof queue !== 'string' || queue.length > 250000) throw new Error('Invalid shortcut queue.');
  return queue.split(/\r?\n/).filter(line => line.trim()).map((line, index) => {
    const match = /^([^|]+)\|([^|]+)\|(.+)$/.exec(line);
    if (!match) throw new Error('Invalid outbox row ' + (index + 1) + '.');
    return { id: match[1], timestamp: match[2], line: match[3] };
  });
}
function validateRow(row) {
  if (!row.id || !/^\d{4}-\d\d-\d\d$/.test(row.date) || !['debit','credit','self_transfer'].includes(row.type)
    || !Number.isFinite(row.amount) || row.amount <= 0 || !categories.includes(row.category)
    || (row.myShareAmount != null && (!Number.isFinite(row.myShareAmount) || row.myShareAmount < 0 || row.myShareAmount > row.amount))) {
    throw new Error('Invalid transaction.');
  }
}
function readData(book) {
  const transactions = readRows(book.getSheetByName('Transactions'), TX).map(row => ({
    ...row, amount: Number(row.amount), myShareAmount: row.myShareAmount === '' ? null : Number(row.myShareAmount),
    isOutlier: row.isOutlier === true, isPendingSplit: row.isPendingSplit === true
  }));
  const settings = { ...defaults, ...readRows(book.getSheetByName('Settings'), SETTINGS)[0] };
  return { transactions, rules: readRows(book.getSheetByName('Rules'), RULE), settings };
}
function readRows(tab, fields) {
  const count = tab.getLastRow() - 1;
  if (count <= 0) return [];
  return tab.getRange(2, 1, count, fields.length).getValues().filter(row => row[0] !== '').map(values => Object.fromEntries(fields.map((field, index) => {
    let value = values[index];
    if (field === 'categoryBudgets' || field === 'recurringTemplates') value = value ? JSON.parse(value) : defaults[field];
    if (value instanceof Date) value = field === 'timestamp' ? value.toISOString() : today(value);
    return [field, value];
  })));
}
function writeRows(tab, fields, records) {
  const previousCount = tab.getLastRow() - 1;
  const needed = records.length + 1 - tab.getMaxRows();
  if (needed > 0) tab.insertRowsAfter(tab.getMaxRows(), needed);
  if (records.length) {
    const values = records.map(row => fields.map(field => {
      const value = row[field];
      if (value == null) return '';
      if (typeof value === 'object') return JSON.stringify(value);
      return typeof value === 'string' && /^[=+'@-]/.test(value) ? "'" + value : value;
    }));
    const range = tab.getRange(2, 1, records.length, fields.length);
    range.setNumberFormat('@');
    range.setValues(values);
  }
  if (previousCount > records.length) tab.getRange(records.length + 2, 1, previousCount - records.length, fields.length).clearContent();
}
