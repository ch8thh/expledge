import { digest, seconds, validToken } from './auth.js';
import { alertCandidates, classifyAlert, materializeAlert, parseBankAlert } from './bank-alert.js';
import { readLedger, writeLedger } from './api/ledger.js';
import { gmailAiAvailable, suggestCategories } from './categorization.js';
import { apply, categoryNames, resolveCategory } from '../src/domain.js';

const scope = 'https://www.googleapis.com/auth/gmail.readonly';
export const gmailScope = scope;
export const gmailConfigured = env => Boolean(env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET &&
  validToken(env.GMAIL_TOKEN_SECRET) && env.LEDGER_ORIGIN);

async function encryptionKey(secret) {
  const bytes = Uint8Array.from(secret.match(/../g), value => Number.parseInt(value, 16));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function protectToken(token, secret, accountId) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encode = new TextEncoder();
  const buffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encode.encode(accountId) },
    await encryptionKey(secret), encode.encode(token));
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(buffer)));
}
async function revealToken(blob, secret, accountId) {
  const bytes = Uint8Array.from(atob(blob), letter => letter.charCodeAt(0));
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12),
    additionalData: new TextEncoder().encode(accountId) }, await encryptionKey(secret), bytes.slice(12));
  return new TextDecoder().decode(data);
}

export async function googleTokens(env, parameters) {
  const body = new URLSearchParams({ ...parameters, client_id: env.GMAIL_CLIENT_ID.trim(),
    client_secret: env.GMAIL_CLIENT_SECRET.trim() }).toString();
  for (const url of ['https://oauth2.googleapis.com/token', 'https://www.googleapis.com/oauth2/v4/token']) {
    let response;
    try {
      response = await fetch(url, { method: 'POST', redirect: 'manual',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    } catch { continue; }
    if (response.ok) return response.json();
    if (response.status >= 400 && response.status < 429) {
      const result = await response.json().catch(() => ({}));
      throw Error(result.error === 'invalid_grant' ? 'reconnect' : 'provider');
    }
    await response.body?.cancel();
  }
  throw Error('provider');
}

export async function gmail(path, token) {
  for (const endpoint of ['https://gmail.googleapis.com', 'https://www.googleapis.com']) {
    let response;
    try {
      response = await fetch(endpoint + '/gmail/v1/users/me/' + path, {
        redirect: 'manual', headers: { Authorization: 'Bearer ' + token }
      });
    } catch { continue; }
    if (response.ok) return response.json();
    if (response.status >= 400 && response.status < 429) throw Error('gmail-' + response.status);
    await response.body?.cancel();
  }
  throw Error('provider');
}

export async function resolveAlert(db, accountId, id, resolution, connection, ai) {
  let suggestion;
  for (let attempt = 0; attempt < 4; attempt++) {
    const pending = await db.prepare(`SELECT entry FROM ledger_bank_alerts
      WHERE account_id = ? AND id = ? AND state = 'pending'`).bind(accountId, id).first();
    if (!pending) return 'gone';
    const current = await readLedger(db, accountId);
    if (!current) return 'gone';
    const { version, data, deleted } = current;
    const alert = JSON.parse(pending.entry);
    const strategy = resolution ? null : classifyAlert(alert, data);
    if (strategy?.review) return 'review';
    const match = resolution?.matchId ? alertCandidates(alert, data).find(row => row.id === resolution.matchId) : strategy?.match;
    if (resolution?.matchId && !match) return 'changed';
    const category = resolution?.category ? resolveCategory(data.settings, resolution.category) : undefined;
    if (resolution?.category && !category) return 'changed';
    let row = materializeAlert(id, alert, data.rules, match, category);
    if (ai && row.category === 'Uncategorized' && alert.merchant) {
      if (suggestion === undefined) {
        try { [suggestion] = await suggestCategories(ai, categoryNames(data.settings), data.rules, [alert.merchant]); }
        catch { suggestion = 'Uncategorized'; }
      }
      if (suggestion && categoryNames(data.settings).includes(suggestion)) row = { ...row, category: suggestion };
    }
    const skip = resolution?.skip || deleted.has(id) || (!match && data.transactions.some(item => item.id === id));
    const updated = skip ? data : apply(data, { rows: [row], newCredits: !match && row.type === 'credit' ? [row] : [] });
    if (await writeLedger(db, accountId, version, data, updated, { id, connection })) return 'done';
  }
  return 'changed';
}

export async function scanGmail(env, accountId, force = false) {
  const db = env.LEDGER_DB;
  const now = seconds();
  const connection = await db.prepare(`UPDATE ledger_gmail SET lease_until = ?, until_time = COALESCE(until_time, ?)
    WHERE account_id = ? AND lease_until <= ? AND (? = 1 OR next_at <= ?) RETURNING *`)
    .bind(now + 120, now - 60, accountId, now, Number(force), now).first();
  if (!connection) return;
  const conn = connection.connection_id;
  const lease = connection.lease_until;
  const ai = connection.ai_categories && gmailAiAvailable(env) ? env : null;
  try {
    const refresh = await revealToken(connection.refresh_token, env.GMAIL_TOKEN_SECRET, accountId);
    const { access_token: token } = await googleTokens(env, { grant_type: 'refresh_token', refresh_token: refresh });
    if (!token) throw Error('provider');
    const senders = JSON.parse(connection.senders);
    const query = '{' + senders.map(sender => 'from:' + sender).join(' ') + '} in:inbox after:' +
      connection.since + ' before:' + connection.until_time;
    const params = new URLSearchParams({ q: query, maxResults: '4' });
    if (connection.page_token) params.set('pageToken', connection.page_token);
    const listing = await gmail('messages?' + params, token);
    for (const message of listing.messages ?? []) {
      if (!/^[a-z0-9]+$/i.test(message.id)) continue;
      const id = 'gmail-' + (await digest(connection.mailbox_id + ':' + message.id)).slice(0, 48);
      const prior = await db.prepare('SELECT state FROM ledger_bank_alerts WHERE account_id = ? AND id = ?').bind(accountId, id).first();
      if (prior) {
        if (prior.state === 'pending') await resolveAlert(db, accountId, id, null, conn, ai);
        continue;
      }
      let detail;
      try { detail = await gmail('messages/' + message.id + '?format=full', token); }
      catch (error) { if (error.message === 'gmail-404') continue; throw error; }
      const alert = parseBankAlert(detail, senders);
      const added = await db.prepare(`INSERT INTO ledger_bank_alerts (account_id, id, entry, state, created)
        SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM ledger_gmail WHERE account_id = ? AND connection_id = ? AND lease_until = ?)
        ON CONFLICT (account_id, id) DO NOTHING`).bind(accountId, id, alert ? JSON.stringify(alert) : null,
        alert ? 'pending' : 'ignored', now, accountId, conn, lease).run();
      if (alert && added.meta.changes) await resolveAlert(db, accountId, id, null, conn, ai);
    }
    const more = listing.nextPageToken ?? null;
    await db.prepare(`UPDATE ledger_gmail SET since = ?, until_time = ?, page_token = ?,
      next_at = ?, last_scan = ?, lease_until = 0, status = '' WHERE account_id = ? AND connection_id = ? AND lease_until = ?`)
      .bind(more ? connection.since : Math.max(connection.since, connection.until_time - 60), more ? connection.until_time : null,
        more, now + (more ? 1 : 300), now, accountId, conn, lease).run();
  } catch (error) {
    const reconnect = ['reconnect', 'gmail-401', 'gmail-403'].includes(error.message);
    await db.prepare(`UPDATE ledger_gmail SET next_at = ?, lease_until = 0, status = ?,
      page_token = CASE WHEN ? = 1 THEN NULL ELSE page_token END
      WHERE account_id = ? AND connection_id = ? AND lease_until = ?`).bind(now + (reconnect ? 86400 : 300),
      reconnect ? 'Reconnect Gmail to resume scanning.' : 'Gmail scan will retry automatically.',
      Number(error.message === 'gmail-400' && Boolean(connection.page_token)), accountId, conn, lease).run();
  }
}
