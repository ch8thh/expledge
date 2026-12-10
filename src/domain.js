export const categories = ['Food', 'Travel', 'Petrol', 'Shopping', 'Bills & Subscriptions', 'Entertainment', 'Groceries', 'Uncategorized'];
export const defaults = { monthlyBudget: 0, categoryBudgets: {}, customCategories: [], baseBalance: 0, lastCalibratedDate: '', recurringTemplates: [] };
const builtin = [
  ['Groceries', 'BLINKIT|ZEPTO|INSTAMART|BIGBASKET|BIG BASKET|DMART|D MART|RELIANCE SMART|SMART BAZAAR|SUPERMARKET|GROCERY|GROCERIES|NATURES BASKET|AMAZON FRESH|JIOMART|MORE SUPERMARKET|SPAR HYPERMARKET'],
  ['Food', 'SWIGGY|ZOMATO|DOMINOS|DOMINO S|KFC|MCDONALDS|MCDONALD S|BURGER KING|STARBUCKS|CAFE|CAFFE|COFFEE BAR|CAFE COFFEE DAY|RESTAURANT|BAKERY|EATCLUB|BOX8|FAASOS|REBEL FOODS|BEHROUZ|EAT SURE|EATSURE|PIZZA HUT|SUBWAY|CHAAYOS|CHAI POINT|BIRYANI|DOSA|DARSHINI|MESS HALL'],
  ['Petrol', 'HPCL|BPCL|IOCL|SHELL|NAYARA|PETROL|FUEL|SERVICE STATION|INDIAN OIL|INDIANOIL|BHARAT PETROLEUM|HINDUSTAN PETROLEUM|JIO BP|JIOBP'],
  ['Travel', 'UBER|OLA|RAPIDO|NAMMA YATRI|IRCTC|BMTC|BMRCL|METRO|REDBUS|KSRTC|MAKEMYTRIP|INDIGO|FASTAG|BLUSMART|YATRA|IXIGO|ABHIBUS|CONFIRMTKT|CLEARTRIP|AIR INDIA|AKASA AIR|SPICEJET|GOIBIBO'],
  ['Entertainment', 'BOOKMYSHOW|BOOK MY SHOW|PVR|INOX|NETFLIX|SPOTIFY|YOUTUBE|APPLE TV|APPLE MUSIC|PRIME VIDEO|AMAZON PRIME|HOTSTAR|SONYLIV|ZEE5|JIOCINEMA|CINEPOLIS|STEAM GAMES'],
  ['Bills & Subscriptions', 'AIRTEL|JIO|BESCOM|ACT FIBRENET|BSNL|TATA PLAY|TATAPLAY|JIOFIBER|JIO FIBER|VODAFONE IDEA|VI RECHARGE|ELECTRICITY BILL|WATER BILL|GAS BILL|INDANE|BHARAT GAS|HP GAS|GOOGLE ONE|ICLOUD|MICROSOFT 365'],
  ['Shopping', 'AMAZON|FLIPKART|MYNTRA|AJIO|DECATHLON|MEESHO|NYKAA|TATA CLIQ|CROMA|RELIANCE DIGITAL|SHOPPERS STOP|LIFESTYLE STORES|FIRSTCRY|UNIQLO|IKEA']
];
export const normalize = value => String(value ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}@]+/gu, ' ').trim();
export const CATEGORY_NAME_LIMIT = 40;
export const categoryNames = settings => [...categories.filter(name => name !== 'Uncategorized' && !(settings?.removedCategories ?? []).includes(name)), ...(settings?.customCategories ?? []).filter(name => name !== 'Uncategorized'), 'Uncategorized'];
export const cleanCategoryName = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
export function resolveCategory(settings, value) {
  const name = normalize(value);
  return name ? categoryNames(settings).find(category => normalize(category) === name) : undefined;
}
export function validCategoryName(name) {
  return Boolean(normalize(name)) && name.length <= CATEGORY_NAME_LIMIT;
}
export const validBalancePin = pin => typeof pin === 'string' && /^[0-9]{4}$/.test(pin);
export function validBalancePinSetting(setting) {
  return typeof setting?.salt === 'string' && /^[a-f0-9-]{36}$/.test(setting.salt) &&
    typeof setting.hash === 'string' && /^[a-f0-9]{64}$/.test(setting.hash);
}
export async function balancePinHash(pin, salt) {
  const bytes = new TextEncoder().encode('ledger-balance-pin:' + salt + ':' + pin);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    byte => byte.toString(16).padStart(2, '0')).join('');
}
export const round = n => Math.round(n * 100) / 100;
export const indiaDate = (date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date).filter(part => part.type !== 'literal').reduce((obj, part) => ({ ...obj, [part.type]: part.value }), {});
export const today = (date = new Date()) => {
  const { year, month, day } = indiaDate(date);
  return [year, month, day].join('-');
};
const indiaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
export const validTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
export const indiaTime = date => indiaClock.format(date);
export function transactionTime(row) {
  if (row.time !== undefined) return validTime(row.time) ? row.time : '';
  if (row.source === 'statement') return '';
  const date = new Date(row.timestamp);
  return Number.isFinite(date.getTime()) && today(date) === row.date ? indiaTime(date) : '';
}
export function compareTransactions(a, b) {
  return b.date.localeCompare(a.date) || transactionTime(b).localeCompare(transactionTime(a)) ||
    b.timestamp.localeCompare(a.timestamp);
}
export function merchantName(raw) {
  const clean = String(raw).replace(/[\w.+-]+@[\w.-]+/g, '').replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/gi, '')
    .replace(/(\w)-(?=\d{6,})|(\d)-(?=[A-Za-z])/g, (_, word, digit) => (word || digit) + '/').split(/[\/|]+|\s+-\s+/)
    .map(part => part.replace(/\b\d{6,}\b/g, '').replace(/^\s*(?:UPI|IMPS|NEFT|RTGS)(?:\s+|[-:]+|$)/i, '').trim())
    .filter(part => part && !/^(?:p2[am]|dr|cr|upi|imps|neft|rtgs|payment|paid|transfer|\d+|[-\s]+)$/i.test(part));
  return (clean[0] || 'Unknown merchant').replace(/\b[A-Z]{2,}\b/g, word => word[0] + word.slice(1).toLowerCase());
}
export function categorize(raw, rules, settings) {
  const normalized = ' ' + normalize(raw) + ' ';
  const matchText = (text, keyword) => {
    const word = normalize(keyword);
    return word && text.includes(' ' + word + ' ');
  };
  const rule = rules.find(row => matchText(normalized, row.keyword));
  // Keep the merchant part of a UPI address and drop the payment provider.
  const merchantText = ' ' + normalize(String(raw ?? '').replace(/([\w.+-]+)@[\w.-]+/g, '$1')) + ' ';
  const canteen = /(?:^| )\p{L}*canteens?\d*(?= |$)/u.test(merchantText) ||
    ['cafeteria', 'food court', 'mess hall'].some(word => matchText(merchantText, word));
  const match = canteen ? 'Food' : builtin.find(([, words]) => words.split('|').some(word => matchText(merchantText, word)))?.[0];
  const chosen = rule?.category || match || 'Uncategorized';
  return { category: settings ? (resolveCategory(settings, chosen) || 'Uncategorized') : chosen, merchant: rule?.cleanMerchantName || merchantName(raw) };
}
export function bankReference(text) {
  const value = String(text ?? '');
  const tagged = /\b(?:upi\s+ref(?:erence)?|ref(?:erence)?|utr|rrn)\s*(?:no\.?|number|id)?\s*[:#-]?\s*([a-z0-9]{8,32})\b/i.exec(value);
  const upi = /\bupi\s*[\/-]\s*(?:p2[am]\s*[\/-]\s*)?(\d{12})(?=[\/\s-]|$)/i.exec(value);
  return (tagged?.[1] || upi?.[1] || '').toLowerCase();
}
export function fingerprint(row) {
  // The canonical tuple avoids collisions from short integer hashes.
  return JSON.stringify([row.date, round(row.amount), normalize(row.rawNarration), row.type === 'self_transfer' ? '' : row.type]);
}
export const spend = row => row.type === 'debit' ? (row.myShareAmount ?? row.amount) : 0;
export const flow = row => row.type === 'debit' ? -row.amount : row.type === 'credit' ? row.amount : 0;
export function afterCalibration(row, checkpoint) {
  if (!checkpoint) return true;
  const [date, cutoff] = checkpoint.split('|');
  return row.date > date || (row.date === date && Boolean(cutoff) && row.timestamp > cutoff && row.source !== 'statement');
}
export function parseShortcut(line, id, timestamp, rules, dateOverride) {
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
  const row = { id, timestamp, date: dateOverride || today(new Date(timestamp)), time: indiaTime(new Date(timestamp)), type, amount,
    myShareAmount: divisor ? round(amount / Number(divisor)) : null, category: alias && type === 'debit' ? alias : classified.category,
    merchant: note ? classified.merchant : type === 'credit' ? 'Money in' : alias || 'Unknown merchant',
    rawNarration: note || line, source: 'shortcut', isOutlier: false, isPendingSplit: Boolean(divisor) && round(amount / Number(divisor)) < amount };
  row.hash = fingerprint(row);
  return row;
}
export function shortcutCategoryPicker(settings) {
  const names = categoryNames(settings);
  let addCategoryOption = '+ Add a new category…';
  while (names.includes(addCategoryOption)) addCategoryOption = '+' + addCategoryOption;
  return { categories: names, categoryPicker: [...names, addCategoryOption], addCategoryOption };
}

export function structuredShortcut(entry, timestamp, settings) {
  const amount = entry.amount;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0.01 ||
      !Number.isSafeInteger(Math.round(amount * 100)) || round(amount) !== amount) {
    throw new Error('Enter a positive amount with up to two decimal places.');
  }
  if (entry.note != null && (typeof entry.note !== 'string' || entry.note.length > 600)) {
    throw new Error('Notes must be at most 600 characters.');
  }
  const name = cleanCategoryName(entry.category);
  const existing = resolveCategory(settings, name);
  if (!existing && (![true, 1].includes(entry.createCategory) || !validCategoryName(name))) {
    throw new Error('Choose a category or enter a valid new category name.');
  }
  const note = entry.note?.trim() ?? '';
  const date = new Date(timestamp);
  const row = {
    id: entry.id, timestamp, date: today(date), time: indiaTime(date), type: 'debit', amount,
    category: existing || name, merchant: note || existing || name, rawNarration: note, source: 'shortcut',
    myShareAmount: null, isOutlier: false, isPendingSplit: false
  };
  return { row: { ...row, hash: fingerprint(row) }, addCategory: existing ? undefined : name };
}

export function apply(data, operation) {
  const rows = new Map(data.transactions.map(row => [row.id, row]));
  if (operation.deleteTransaction) rows.delete(operation.deleteTransaction);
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
  if (operation.settings) settings = { ...settings, ...operation.settings, customCategories: settings.customCategories ?? [] };
  const deletedCategory = resolveCategory(settings, operation.deleteCategory);
  if (deletedCategory && deletedCategory !== 'Uncategorized') {
    const removedKey = normalize(deletedCategory);
    for (const row of rows.values()) {
      if (normalize(row.category) === removedKey) rows.set(row.id, { ...row, category: 'Uncategorized' });
    }
    rules = rules.filter(rule => normalize(rule.category) !== removedKey);
    const categoryBudgets = Object.fromEntries(Object.entries(settings.categoryBudgets ?? {}).filter(([name]) => normalize(name) !== removedKey));
    settings = { ...settings, categoryBudgets,
      customCategories: (settings.customCategories ?? []).filter(name => normalize(name) !== removedKey),
      removedCategories: categories.includes(deletedCategory) ? [...new Set([...(settings.removedCategories ?? []), deletedCategory])] : (settings.removedCategories ?? []) };
  }
  const customCategory = cleanCategoryName(operation.addCategory);
  if (validCategoryName(customCategory) && !resolveCategory(settings, customCategory)) {
    const builtinCategory = categories.find(name => normalize(name) === normalize(customCategory));
    settings = builtinCategory
      ? { ...settings, removedCategories: (settings.removedCategories ?? []).filter(name => name !== builtinCategory) }
      : { ...settings, customCategories: [...(settings.customCategories ?? []), customCategory] };
  }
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
