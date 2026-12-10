import { bankReference, categorize, fingerprint, round, transactionTime, validTime } from './domain.js';

const aliases = {
  date: ['transaction date','transaction date and time','transaction date time','txn date','txn date time','txn dt','tran date','tran date time','tran dt','date','date time','posting date','booking date','value date'],
  time: ['transaction time','txn time','tran time','time'],
  narration: ['narration','description','transaction details','particulars','remarks','transaction remarks','transaction description','txn description','details','txn particulars','transaction particulars','particular'],
  debit: ['withdrawal amt','withdrawal amount','withdrawal','withdrawals','debit','debit amount','debit amt','withdrawals dr','dr amount','dr','withdrawal dr','debit inr'],
  credit: ['deposit amt','deposit amount','deposit','deposits','credit','credit amount','credit amt','deposits cr','cr amount','cr','deposit cr','credit inr'],
  balance: ['closing balance','balance','running balance','available balance','balance inr','closing bal','balance amount','balance rs']
};
const header = text => String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(?:inr|rs)\b/g, '').trim();
const presets = [
  ['HDFC', ['narration','withdrawal amt','deposit amt','closing balance']],
  ['SBI', ['txn date','description','debit','credit']],
  ['ICICI', ['transaction remarks','withdrawal amount','deposit amount']],
  ['Axis', ['transaction date','particulars','debit','credit']],
  ['Kotak', ['transaction date','description','debit','credit']],
  ['Federal', ['transaction date','particulars','withdrawals','deposits']],
  ['Canara', ['tran date','particulars','debit','credit']]
];
export const MAX_STATEMENT_BYTES = 10 * 1024 * 1024;

export async function readStatement(file) {
  if (file.size > MAX_STATEMENT_BYTES) throw new Error('Statement is too large. Choose a file smaller than 10 MB.');
  if (/\.xlsx$/i.test(file.name)) {
    const xlsx = await import('xlsx');
    const workbook = xlsx.read(await file.arrayBuffer(), { cellDates: true });
    return workbook.SheetNames.map(name => ({ name, date1904: Boolean(workbook.Workbook?.WBProps?.date1904), rows: xlsx.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '', blankrows: false }) }));
  }
  if (!/\.csv$/i.test(file.name)) throw new Error('Choose a CSV or XLSX statement.');
  const { default: Papa } = await import('papaparse');
  const raw = await file.text();
  const guesses = [',', ';', '\t', '|'].map(delimiter => Papa.parse(raw, { delimiter, skipEmptyLines: 'greedy' }));
  const score = result => Math.max(0, ...result.data.slice(0, 40).map(row => Object.values(detect([row]).mapping).filter(index => index >= 0).length));
  const parsed = guesses.sort((a,b) => score(b) - score(a) || Math.max(0, ...b.data.slice(0,40).map(row => row.length)) - Math.max(0, ...a.data.slice(0,40).map(row => row.length)))[0];
  if (parsed.errors.some(error => error.type === 'Quotes')) throw new Error('The CSV contains an unclosed or malformed quoted field.');
  return [{ name: file.name, rows: parsed.data }];
}
export function detect(rows, selected) {
  let best = { line: 0, mapping: {}, score: -1, bank: '' };
  const candidates = selected == null ? rows.slice(0, 60) : [rows[selected]];
  candidates.forEach((cells, index) => {
    if (!cells) return;
    const labels = cells.map(header);
    const mapping = Object.fromEntries(Object.entries(aliases).map(([key, names]) => [key, names.map(name => labels.indexOf(name)).find(i => i >= 0) ?? -1]));
    const score = Object.values(mapping).filter(i => i >= 0).length;
    const bank = presets.find(([, names]) => names.every(name => labels.includes(name)))?.[0] || '';
    if (score > best.score) best = { line: selected ?? index, mapping, score, bank };
  });
  return best;
}
const monthLabels = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const dayInMillis = 86_400_000;

function calendarDate(year, month, day) {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return year > 0 && year <= 9999 && date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : '';
}

export function statementDate(value, { monthFirst = false, date1904 = false, spreadsheet = false } = {}) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return calendarDate(value.getFullYear(), value.getMonth() + 1, value.getDate());
  }
  const text = String(value ?? '').trim();
  if ((spreadsheet && typeof value === 'number') || /^\d{5,7}(?:\.\d+)?$/.test(text)) {
    const serial = Math.floor(Number(value));
    if (!Number.isFinite(serial) || serial < (date1904 ? 0 : 1) || serial > 2_958_465 || (!date1904 && serial === 60)) return '';
    const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31);
    const date = new Date(epoch + (serial - (!date1904 && serial > 60 ? 1 : 0)) * dayInMillis);
    return calendarDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }
  const dateText = text.replace(/(?:T|\s+)\d{1,2}:\d{2}.*$/i, '').trim();
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(dateText);
  if (iso) return calendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const named = /^(?:(\d{1,2})[-/.\s]+([a-z]{3,9})|([a-z]{3,9})[-/.\s]+(\d{1,2}))[,.\s/-]+(\d{4}|\d{2})$/i.exec(dateText);
  if (named) {
    const [, firstDay, secondMonth, firstMonth, secondDay, year] = named;
    const month = monthLabels.indexOf((firstMonth || secondMonth).slice(0, 3).toLowerCase()) + 1;
    return calendarDate(Number(year) + (year.length === 2 ? 2000 : 0), month, Number(firstDay || secondDay));
  }
  const numeric = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/.exec(dateText);
  if (!numeric) return '';
  const [, first, second, year] = numeric;
  const [day, month] = monthFirst ? [second, first] : [first, second];
  return calendarDate(Number(year) + (year.length === 2 ? 2000 : 0), Number(month), Number(day));
}
function clockTime(hour, minute) {
  const time = String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
  return validTime(time) ? time : null;
}

function statementTime(value, separate = false) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    const hour = value.getHours(), minute = value.getMinutes();
    return separate || hour || minute || value.getSeconds() ? clockTime(hour, minute) : null;
  }
  const text = String(value ?? '').trim();
  if (/^\d+\.\d+$/.test(text) || (separate && text === '0')) {
    const number = Number(text);
    const minutes = Math.floor((number % 1) * 1440 + 1e-6);
    return minutes || separate ? clockTime(Math.floor(minutes / 60), minutes % 60) : null;
  }
  const match = (separate
    ? /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/i
    : /(?:T|\s)(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:\s*(am|pm))?/i).exec(text);
  if (!match) return null;
  let hour = Number(match[1]);
  if (match[3]) {
    if (hour < 1 || hour > 12) return null;
    hour = hour % 12 + (match[3].toLowerCase() === 'pm' ? 12 : 0);
  }
  return clockTime(hour, Number(match[2]));
}

function amount(value) {
  const text = String(value ?? '').trim();
  if (!text || text === '-') return null;
  const cleaned = text.replace(/^(?:INR|Rs\.?)/i, '').replace(/[₹,\s]/g, '');
  const match = /^([+-]?\d+(?:\.\d+)?|\(\d+(?:\.\d+)?\))(CR|DR)?$/i.exec(cleaned);
  if (!match) return NaN;
  const magnitude = Number(match[1].replace(/\((.*)\)/, '-$1'));
  return match[2]?.toUpperCase() === 'DR' ? -Math.abs(magnitude) : magnitude;
}

export function prepareImport(matrix, line, columns, data, newestFirst, now = new Date(), dateOptions) {
  const { date, time, narration, debit, credit, balance } = columns;
  if (date < 0 || narration < 0 || (debit < 0 && credit < 0)) throw new Error('Map Date, Narration and at least one amount column.');
  const selected = Object.values(columns).filter(i => i >= 0);
  if (new Set(selected).size !== selected.length) throw new Error('Use a different column for each field.');
  const known = new Set(data.transactions.filter(row => row.source === 'statement').map(row => row.hash));
  const rows = [];
  let invalid = 0, duplicates = 0, latest = null;
  for (const cells of matrix.slice(line + 1)) {
    if (!cells.some(cell => String(cell).trim())) continue;
    const key = statementDate(cells[date], dateOptions);
    const rawNarration = String(cells[narration] ?? '').trim();
    const dr = Math.abs(amount(cells[debit]));
    const cr = Math.abs(amount(cells[credit]));
    if (!key || !rawNarration || !Number.isFinite(dr + cr) || Boolean(dr) === Boolean(cr)) { invalid++; continue; }
    const closing = amount(cells[balance]);
    if (!latest || key > latest.date || (key === latest.date && !newestFirst)) latest = { date: key, closing };
    const row = {
      id: crypto.randomUUID(), timestamp: now.toISOString(), date: key,
      time: statementTime(cells[time], true) ?? statementTime(cells[date]), type: dr ? 'debit' : 'credit',
      amount: round(dr || cr), bankReference: bankReference(rawNarration), myShareAmount: null, ...categorize(rawNarration, data.rules, data.settings), rawNarration,
      source: 'statement', isOutlier: false, isPendingSplit: false
    };
    row.hash = fingerprint(row);
    if (known.has(row.hash)) { duplicates++; continue; }
    known.add(row.hash);
    const candidates = data.transactions.filter(old => old.source !== 'statement'
      && (old.type === row.type || old.type === 'self_transfer') && Math.abs(round(old.amount - row.amount)) <= 1
      && Math.abs(Date.parse(old.date) - Date.parse(key)) <= dayInMillis);
    rows.push({ row, candidates });
  }
  return { rows, invalid, duplicates, latest };
}
export function mergeStatement(row, old) {
  if (!old) return row;
  const myShareAmount = old.myShareAmount == null ? null : Math.min(old.myShareAmount, row.amount);
  const time = row.time || (row.date === old.date ? transactionTime(old) : '') || null;
  return { ...row, time, id: old.id, merchant: old.source === 'gmail' && old.merchant !== 'Unknown merchant' ? old.merchant : row.merchant,
    bankReference: row.bankReference || old.bankReference, category: old.category === 'Uncategorized' ? row.category : old.category,
    type: old.type, myShareAmount, isOutlier: old.isOutlier,
    isPendingSplit: old.isPendingSplit && row.amount > myShareAmount };
}
