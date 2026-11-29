import { configured, json, revokeSession, sameOrigin, session, sessionCookie } from '../../auth.js';

export async function onRequestGet({ request, env }) {
  return json({ account: await session(request, env), signInAvailable: configured(env), signInOrigin: env.LEDGER_ORIGIN || null });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Invalid request origin.' }, 403);
  await revokeSession(request, env);
  const response = json({ ok: true });
  response.headers.append('Set-Cookie', sessionCookie('', 0));
  return response;
}
