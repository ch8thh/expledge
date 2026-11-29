import { bankReference, categorize, fingerprint, normalize, today, transactionTime } from '../src/domain.js';
import { statementDate } from '../src/importer.js';

export const validSender = value => /^[a-z0-9][a-z0-9._+-]*@[a-z0-9.-]+\.[a-z]{2,}$/i.test(value) && value.length <= 160;
const money = '(?:₹|INR\\b|Rs\\.?)\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)';
const debitCue = /\b(?:debited|spent|paid|purchase|sent to|withdrawn)\b/i;
const creditCue = /\b(?:credited|received from|refund(?:ed)?)\b/i;
const otherAmount = /\b(?:avail(?:able)?|closing|remaining|current|total|outstanding)\s+(?:credit\s+)?(?:bal(?:ance)?|limit|due)\b/i;
const generic = /^(?:unknown merchant|upi|pos|purchase|card transaction|payment|debit|credit|transaction|account|a c|a\/c|card|bank account)\b/i;

export function parseBankAlert(message, allowedSenders) {
  const headers = message.payload?.headers ?? [];
  const from = headers.find(header => header.name.toLowerCase() === 'from')?.value?.trim() ?? '';
  const sender = (/<([^<>]+)>$/.exec(from)?.[1] ?? from).toLowerCase();
  if (!allowedSenders.includes(sender) || !message.labelIds?.includes('INBOX')) return null;
  const domain = sender.split('@')[1];
  const auth = headers.find(header => header.name.toLowerCase() === 'authentication-results' &&
    /^mx\.google\.com;/i.test(header.value))?.value ?? '';
  const authenticated = [...auth.matchAll(/\bdmarc=pass[^;]*\bheader\.from=([a-z0-9.-]+)/gi)]
    .some(result => result[1].toLowerCase() === domain);

  const subject = headers.find(header => header.name.toLowerCase() === 'subject')?.value ?? '';
  const parts = [message.payload];
  let text = '';
  while (parts.length) {
    const part = parts.shift();
    if (part?.mimeType === 'text/plain' && part.body?.data) {
      try {
        const bytes = Uint8Array.from(atob(part.body.data.slice(0, 16384).replaceAll('-', '+').replaceAll('_', '/')),
          char => char.charCodeAt(0));
        text += '\n' + new TextDecoder().decode(bytes);
      } catch { /* Use the next readable part. */ }
    }
    parts.push(...(part?.parts ?? []));
    if (text.length > 10000) break;
  }
  text = subject + '\n' + (text || message.snippet || '');
  if (/\b(?:one.time password|otp|transaction (?:failed|declined)|(?:failed|declined) transaction)\b/i.test(subject)) return null;
  const date = new Date(Number(message.internalDate));
  if (!Number.isFinite(date.getTime())) return null;
  const candidates = new Map();
  for (const clause of text.split(/\n|(?<=[.!?])\s+/)) {
    const line = clause.split(otherAmount)[0];
    const debit = debitCue.test(line), credit = creditCue.test(line);
    if (debit === credit) continue;
    const amounts = [...line.matchAll(new RegExp(money, 'gi'))];
    if (amounts.length !== 1) continue;
    const amount = Number(amounts[0][1].replaceAll(',', ''));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const type = debit ? 'debit' : 'credit';
    candidates.set(type + ':' + amount, { type, amount });
  }
  if (candidates.size !== 1) return null;
  const { type, amount } = candidates.values().next().value;
  const payee = /\b(?:merchant(?: name)?|payee)\s*[:=-]\s*([^\n;,]+)/i.exec(text)?.[1] ||
    /\b(?:spent|paid|purchase(?:d)?|debited|credited|sent|received)\b[^\n]{0,145}?\b(?:at|to|from)\s+([^\n;,]+)/i.exec(text)?.[1];
  const merchant = payee?.split(/\s+(?:on|using|via|ref(?:erence)?|with|a\/c)\b/i)[0]
    ?.replace(/\b[\w.+-]+@[\w.-]+\b|\b\d{6,}\b|<[^>]*>/g, ' ').replace(/\s+/g, ' ').replace(/[.!:]+$/, '').trim().slice(0, 100);
  const explicitDate = /\b(?:on|date[:\s]+)\s*(\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[- ]{1,2}[A-Za-z]{3,9}[- ]{1,2}\d{2,4})\b/i.exec(text);
  const transactionDate = explicitDate ? statementDate(explicitDate[1]) : '';
  const timeMatch = /\b(?:at|time[:\s]*)\s*(\d{1,2}):([0-5]\d)(?::[0-5]\d)?\s*(am|pm)?/i.exec(text);
  let time = null;
  if (timeMatch) {
    const [, hour, minute, period] = timeMatch;
    const n = Number(hour);
    if (period ? n >= 1 && n <= 12 : n <= 23) {
      const hours = period ? n % 12 + (period.toLowerCase() === 'pm' ? 12 : 0) : n;
      time = String(hours).padStart(2, '0') + ':' + minute;
    }
  }
  return {
    date: transactionDate || today(date), time, timestamp: date.toISOString(),
    type, amount, merchant: merchant && !generic.test(merchant) ? merchant : '',
    reference: bankReference(text), certainDate: Boolean(transactionDate), authenticated
  };
}

export function alertCandidates(alert, data) {
  return data.transactions.filter(row => (row.type === alert.type || row.type === 'self_transfer') && row.amount === alert.amount &&
    Math.abs(Date.parse(row.date) - Date.parse(alert.date)) <= 86400000);
}

export function classifyAlert(alert, data) {
  if (!alert.authenticated) return { review: true };
  const candidates = alertCandidates(alert, data);
  if (alert.reference) {
    const same = candidates.filter(row => row.bankReference === alert.reference ||
      bankReference(row.rawNarration) === alert.reference);
    if (same.length === 1) return { match: same[0] };
    if (same.length > 1) return { review: true };
  }
  if (candidates.length === 1) {
    const [row] = candidates;
    const rowTime = transactionTime(row);
    const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    const sameMerchant = alert.merchant && normalize(alert.merchant) === normalize(row.merchant);
    if (row.source !== 'gmail' && row.date === alert.date && rowTime && alert.time &&
        (sameMerchant || generic.test(row.merchant)) && Math.abs(minutes(rowTime) - minutes(alert.time)) <= 10) return { match: row };
  }
  return candidates.length || !alert.merchant || !alert.certainDate ? { review: true } : { add: true };
}

export function materializeAlert(id, alert, rules, match, category) {
  const suggestion = categorize(alert.merchant, rules);
  if (match) return { ...match,
    merchant: alert.merchant && (match.category === 'Uncategorized' || generic.test(match.merchant)) ? alert.merchant : match.merchant,
    category: category || (match.category === 'Uncategorized' ? suggestion.category : match.category),
    time: transactionTime(match) || (match.date === alert.date ? alert.time : null),
    bankReference: match.bankReference || alert.reference
  };
  const row = { id, timestamp: alert.timestamp, date: alert.date, time: alert.time, type: alert.type, amount: alert.amount,
    source: 'gmail', merchant: alert.merchant || 'Unknown merchant', rawNarration: alert.merchant || '',
    bankReference: alert.reference, category: category || suggestion.category,
    myShareAmount: null, isOutlier: false, isPendingSplit: false };
  return { ...row, hash: fingerprint(row) };
}
