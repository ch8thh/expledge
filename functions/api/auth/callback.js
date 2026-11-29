import { configured, cookie, cookieValue, digest, oauthCookie, openAccount,
  randomToken, redirect, seconds, sessionCookie, validToken } from '../../auth.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const clear = cookie(oauthCookie, '', 0);
  const fail = () => redirect('/?sign_in=failed', [clear]);
  const [state, verifier] = (cookieValue(request, oauthCookie) || '').split('.');
  const code = url.searchParams.get('code');
  if (!configured(env) || url.origin !== env.LEDGER_ORIGIN || !code ||
      !validToken(state) || !validToken(verifier) || state !== url.searchParams.get('state')) return fail();
  try {
    const exchange = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', redirect: 'error',
      body: new URLSearchParams({
        code, code_verifier: verifier, grant_type: 'authorization_code', client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: url.origin + '/api/auth/callback'
      })
    });
    if (!exchange.ok) return fail();
    const { access_token: token } = await exchange.json();
    if (!token) return fail();
    const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { redirect: 'error', headers: {
      Authorization: 'Bearer ' + token
    } });
    if (!response.ok) return fail();
    const profile = await response.json();
    if (typeof profile.sub !== 'string' || !profile.sub || typeof profile.email !== 'string' ||
        !profile.email || profile.email_verified !== true) return fail();
    const db = env.LEDGER_DB;
    const account = await openAccount(db, profile, env.LEDGER_LEGACY_OWNER_EMAIL);
    const session = randomToken();
    const lifetime = 30 * 86400;
    await db.batch([
      db.prepare('DELETE FROM ledger_credentials WHERE expires <= ?').bind(seconds()),
      db.prepare("INSERT INTO ledger_credentials (digest, account_id, kind, expires) VALUES (?, ?, 'session', ?)")
        .bind(await digest(session), account, seconds() + lifetime)
    ]);
    return redirect('/', [clear, sessionCookie(session, lifetime)]);
  } catch {
    return fail();
  }
}
