import { categorize, fingerprint, round } from './domain.js';

const aliases = {
  date: ['date','transaction date','txn date','tran date','posting date','transaction date and time','date time','value date','txn dt','tran dt','tran date time'],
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
export async function readStatement(file) {
  if (/\.xlsx$/i.test(file.name)) {
    const xlsx = await import('xlsx');
    const workbook = xlsx.read(await file.arrayBuffer(), { cellDates: true });
    return workbook.SheetNames.map(name => ({ name, rows: xlsx.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '', blankrows: false }) }));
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
export function statementDate(value) {
  if (value instanceof Date && !isNaN(value)) {
    return [value.getFullYear(), value.getMonth() + 1, value.getDate()].map((n,i) => String(n).padStart(i ? 2 : 4,'0')).join('-');
  }
  const text = String(value ?? '').trim();
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T].*)?$/.exec(text);
  const indian = /^(\d{1,2})[-/. ]([A-Za-z]{3,9}|\d{1,2})[-/. ](\d{2}|\d{4})(?:[ T].*)?$/.exec(text);
  if (!iso && !indian) return '';
  let [year, month, day] = iso ? iso.slice(1) : indian.slice(1).reverse();
  if (/[a-z]/i.test(month)) month = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(month.slice(0,3).toLowerCase()) + 1;
  year = Number(year) + (year.length === 2 ? 2000 : 0);
  month = Number(month);
  day = Number(day);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : '';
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

export function prepareImport(matrix, line, columns, data, newestFirst, now = new Date()) {
  const { date, narration, debit, credit, balance } = columns;
  if (date < 0 || narration < 0 || (debit < 0 && credit < 0)) throw new Error('Map Date, Narration and at least one amount column.');
  const selected = Object.values(columns).filter(i => i >= 0);
  if (new Set(selected).size !== selected.length) throw new Error('Use a different column for each field.');
  const known = new Set(data.transactions.filter(row => row.source === 'statement').map(row => row.hash));
  const rows = [];
  let invalid = 0, duplicates = 0, latest = null;
  for (const cells of matrix.slice(line + 1)) {
    if (!cells.some(cell => String(cell).trim())) continue;
    const key = statementDate(cells[date]);
    const rawNarration = String(cells[narration] ?? '').trim();
    const dr = Math.abs(amount(cells[debit]));
    const cr = Math.abs(amount(cells[credit]));
    if (!key || !rawNarration || !Number.isFinite(dr + cr) || Boolean(dr) === Boolean(cr)) { invalid++; continue; }
    const closing = amount(cells[balance]);
    if (!latest || key > latest.date || (key === latest.date && !newestFirst)) latest = { date: key, closing };
    const row = {
      id: crypto.randomUUID(), timestamp: now.toISOString(), date: key, type: dr ? 'debit' : 'credit',
      amount: round(dr || cr), myShareAmount: null, ...categorize(rawNarration, data.rules), rawNarration,
      source: 'statement', isOutlier: false, isPendingSplit: false
    };
    row.hash = fingerprint(row);
    if (known.has(row.hash)) { duplicates++; continue; }
    known.add(row.hash);
    const candidates = data.transactions.filter(old => old.source !== 'statement'
      && (old.type === row.type || old.type === 'self_transfer') && Math.abs(round(old.amount - row.amount)) <= 1
      && Math.abs(Date.parse(old.date) - Date.parse(key)) <= 86400000);
    rows.push({ row, candidates });
  }
  return { rows, invalid, duplicates, latest };
}
export function mergeStatement(row, old) {
  if (!old) return row;
  const myShareAmount = old.myShareAmount == null ? null : Math.min(old.myShareAmount, row.amount);
  return { ...row, id: old.id, category: old.category === 'Uncategorized' ? row.category : old.category,
    type: old.type, myShareAmount, isOutlier: old.isOutlier,
    isPendingSplit: old.isPendingSplit && row.amount > myShareAmount };
}
