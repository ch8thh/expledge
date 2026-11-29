import { configured, cookie, json, oauthCookie, randomToken, redirect } from '../../auth.js';

export async function onRequestGet({ request, env }) {
  if (!configured(env)) return json({ error: 'Google sign-in has not been configured.' }, 503);
  const origin = new URL(request.url).origin;
  if (origin !== env.LEDGER_ORIGIN) return redirect(env.LEDGER_ORIGIN);
  const state = randomToken();
  const verifier = randomToken();
  const nonce = randomToken();
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const challenge = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID.trim(), redirect_uri: origin + '/api/auth/callback',
    response_type: 'code', scope: 'openid email', state, nonce, code_challenge: challenge,
    code_challenge_method: 'S256', prompt: 'select_account'
  });
  return redirect(url.toString(), [cookie(oauthCookie, [state, verifier, nonce].join('.'), 600)]);
}
