import { cookie, cookieValue, digest, session, validToken } from '../../auth.js';
import { gmail, gmailConfigured, gmailScope, googleTokens, protectToken } from '../../gmail-sync.js';
import { gmailAiAvailable } from '../../categorization.js';
import { gmailCookie } from './alerts.js';

function finish(result) {
  return new Response(null, { status: 303, headers: {
    Location: '/?gmail=' + result + '#gmail-alerts', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'Set-Cookie': cookie(gmailCookie, '', 0)
  } });
}
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  if (!gmailConfigured(env) || !code || url.origin !== env.LEDGER_ORIGIN) return finish('failed');
  try {
    const login = JSON.parse(atob(cookieValue(request, gmailCookie) || ''));
    const account = await session(request, env);
    if (!account || account.id !== login.id || login.state !== url.searchParams.get('state') ||
        !validToken(login.state) || !validToken(login.verifier)) return finish('failed');
    const tokens = await googleTokens(env, { grant_type: 'authorization_code', code, code_verifier: login.verifier,
      redirect_uri: env.LEDGER_ORIGIN + '/api/gmail/callback' });
    if (!tokens.refresh_token || !tokens.access_token || !tokens.scope?.split(' ').includes(gmailScope)) return finish('failed');
    const profile = await gmail('profile', tokens.access_token);
    if (typeof profile.emailAddress !== 'string' || !profile.emailAddress) return finish('failed');
    const db = env.LEDGER_DB;
    const id = account.id;
    const stored = await protectToken(tokens.refresh_token, env.GMAIL_TOKEN_SECRET, id);
    const mailbox = await digest(profile.emailAddress.toLowerCase());
    const result = await db.prepare(`INSERT INTO ledger_gmail (account_id, connection_id, mailbox_id, refresh_token, senders, since, ai_categories)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM ledger_passwords WHERE account_id = ?)
      ON CONFLICT (account_id) DO UPDATE SET connection_id = excluded.connection_id, mailbox_id = excluded.mailbox_id,
        refresh_token = excluded.refresh_token, senders = excluded.senders, since = excluded.since,
        ai_categories = excluded.ai_categories,
        until_time = NULL, page_token = NULL, next_at = 0, lease_until = 0, status = '', last_scan = NULL`)
      .bind(id, crypto.randomUUID(), mailbox, stored, JSON.stringify(login.senders), login.since, Number(login.aiCategories === true && gmailAiAvailable(env)), id).run();
    return finish(result.meta.changes ? 'connected' : 'failed');
  } catch {
    return finish('failed');
  }
}
