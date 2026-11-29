import { configured, cookie, cookieValue, digest, oauthCookie, openAccount,
  randomToken, redirect, seconds, sessionCookie, validToken } from '../../auth.js';

function exchangeFailure(status, { error, error_description: description = '' }) {
  if (error === 'invalid_client' || error === 'unauthorized_client') return 'configuration';
  if (error === 'redirect_uri_mismatch' || /redirect.uri/i.test(description)) return 'redirect';
  if (/verifier|challenge|pkce/i.test(description)) return 'verification';
  if (/already|redeemed|used/i.test(description)) return 'used';
  if (/expired/i.test(description)) return 'expired';
  if (error === 'invalid_grant') return 'code';
  if (error === 'invalid_request' || error === 'unsupported_grant_type') return 'request';
  return status >= 500 || status === 429 ? 'provider' : 'exchange';
}

async function exchangeCode(form) {
  const options = {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form.toString()
  };
  const endpoints = [
    'https://oauth2.googleapis.com/token',
    'https://www.googleapis.com/oauth2/v4/token'
  ];
  for (const [index, endpoint] of endpoints.entries()) {
    try {
      const response = await fetch(endpoint, options);
      if (response.ok || (response.status >= 400 && response.status < 429) || index === endpoints.length - 1) {
        return response;
      }
      console.warn('Google OAuth token endpoint unavailable', index, response.status);
      await response.body?.cancel();
    } catch (error) {
      console.warn('Google OAuth token transport failed', index, error.name, error.message);
    }
  }
  return null;
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const clear = cookie(oauthCookie, '', 0);
  const fail = reason => redirect('/?sign_in=failed&reason=' + reason, [clear]);
  const [state, verifier] = (cookieValue(request, oauthCookie) || '').split('.');
  const code = url.searchParams.get('code');
  if (!configured(env) || url.origin !== env.LEDGER_ORIGIN) return fail('configuration');
  if (url.searchParams.has('error') || !code) return fail('google');
  if (!validToken(state) || !validToken(verifier) || state !== url.searchParams.get('state')) return fail('session');
  let stage = 'exchange';
  try {
    const form = new URLSearchParams({
      code, code_verifier: verifier, grant_type: 'authorization_code', client_id: env.GOOGLE_CLIENT_ID.trim(),
      client_secret: env.GOOGLE_CLIENT_SECRET.trim(), redirect_uri: env.LEDGER_ORIGIN + '/api/auth/callback'
    });
    const exchange = await exchangeCode(form);
    if (!exchange) return fail('provider');
    if (!exchange.ok) {
      const failure = await exchange.json().catch(() => ({}));
      return fail(exchangeFailure(exchange.status, failure));
    }
    const { access_token: token } = await exchange.json();
    if (!token) return fail('exchange');
    stage = 'profile';
    const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { redirect: 'error', headers: {
      Authorization: 'Bearer ' + token
    } });
    if (!response.ok) return fail('profile');
    const profile = await response.json();
    if (typeof profile.sub !== 'string' || !profile.sub || typeof profile.email !== 'string' ||
        !profile.email || profile.email_verified !== true) return fail('profile');
    stage = 'storage';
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
  } catch (error) {
    if (stage === 'exchange') console.warn('Google OAuth exchange failed before completion', error.name, error.message);
    return fail(stage === 'exchange' ? 'provider' : stage);
  }
}
