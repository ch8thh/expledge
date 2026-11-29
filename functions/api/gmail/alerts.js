import { cookie, digest, json, randomToken, sameOrigin, seconds, session } from '../../auth.js';
import { alertCandidates, validSender } from '../../bank-alert.js';
import { gmailConfigured, gmailScope, resolveAlert, scanGmail } from '../../gmail-sync.js';
import { readLedger } from '../ledger.js';
import { gmailAiAvailable } from '../../categorization.js';
import { allowAttempt } from '../../password.js';

export const gmailCookie = '__Host-ledger_gmail';

export async function onRequestGet({ request, env }) {
  const account = await session(request, env);
  if (!account) return json({ error: 'Log in to Ledger first.' }, 401);
  const db = env.LEDGER_DB;
  const [connection, queued, current] = await Promise.all([
    db.prepare('SELECT senders, status, last_scan, ai_categories FROM ledger_gmail WHERE account_id = ?').bind(account.id).first(),
    db.prepare(`SELECT id, entry FROM ledger_bank_alerts WHERE account_id = ? AND state = 'pending'
      ORDER BY created DESC, id LIMIT 50`).bind(account.id).all(),
    readLedger(db, account.id)
  ]);
  if (!current) return json({ error: 'Log in to Ledger first.' }, 401);
  return json({ ok: true, available: gmailConfigured(env), aiAvailable: gmailAiAvailable(env),
    connection: connection && { senders: JSON.parse(connection.senders), status: connection.status, lastScan: connection.last_scan, aiCategories: Boolean(connection.ai_categories) },
    pending: queued.results.map(item => {
      const alert = JSON.parse(item.entry);
      return { id: item.id, alert, matches: alertCandidates(alert, current.data).map(row => ({
        id: row.id, merchant: row.merchant, date: row.date
      })) };
    }) });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Invalid request origin.' }, 403);
  const account = await session(request, env);
  const body = await request.json().catch(() => null);
  if (!account || body?.accountId !== account.id) return json({ error: 'Log in to Ledger first.' }, 401);
  const db = env.LEDGER_DB;
  const id = account.id;
  if (body.action === 'disconnect') {
    await db.batch([
      db.prepare('DELETE FROM ledger_gmail WHERE account_id = ?').bind(id),
      db.prepare("DELETE FROM ledger_bank_alerts WHERE account_id = ? AND state = 'pending'").bind(id)
    ]);
    return json({ ok: true });
  }
  if (body.action === 'resolve') {
    if (typeof body.id !== 'string' || !/^gmail-[a-f0-9]{48}$/.test(body.id)) return json({ error: 'Invalid alert.' }, 400);
    const result = await resolveAlert(db, id, body.id, { skip: body.skip === true, matchId: body.matchId, category: body.category });
    return result === 'done' || result === 'gone' ? json({ ok: true })
      : json({ error: 'This alert or transaction changed. Refresh and try again.' }, 409);
  }
  if (!gmailConfigured(env)) return json({ error: 'Gmail sync is not configured.' }, 503);
  if (body.action === 'scan') {
    if (!await allowAttempt(db, 'gmail-scan', id, 20, 900)) return json({ error: 'Please wait for the next scheduled scan.' }, 429);
    await scanGmail(env, id, true);
    return json({ ok: true });
  }
  if (body.action !== 'connect' || body.consent !== true || new URL(request.url).origin !== env.LEDGER_ORIGIN) {
    return json({ error: 'Review and accept the Gmail access notice first.' }, 400);
  }
  const senders = Array.isArray(body.senders) ? [...new Set(body.senders.filter(value => typeof value === 'string')
    .map(value => value.trim().toLowerCase()).filter(Boolean))] : [];
  const days = body.days;
  if (!senders.length || senders.length > 5 || !senders.every(validSender) || ![7, 30, 90, 365].includes(days)) {
    return json({ error: 'Enter up to five exact bank sender addresses and choose how far back to scan.' }, 400);
  }
  const state = randomToken(), verifier = randomToken();
  const challenge = btoa(String.fromCharCode(...(await digest(verifier)).match(/../g).map(byte => Number.parseInt(byte, 16))))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({ client_id: env.GMAIL_CLIENT_ID.trim(),
    redirect_uri: env.LEDGER_ORIGIN + '/api/gmail/callback', response_type: 'code',
    scope: gmailScope, state, code_challenge: challenge, code_challenge_method: 'S256',
    access_type: 'offline', prompt: 'consent select_account' });
  const response = json({ ok: true, url: url.toString() });
  response.headers.append('Set-Cookie', cookie(gmailCookie, btoa(JSON.stringify({ state, verifier, id, senders, aiCategories: body.aiCategories === true && gmailAiAvailable(env),
    since: seconds() - days * 86400 })), 600));
  return response;
}
