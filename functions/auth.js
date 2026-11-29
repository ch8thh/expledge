export const json = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store' }
});

export const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)),
  byte => byte.toString(16).padStart(2, '0')).join('');
export const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
  byte => byte.toString(16).padStart(2, '0')).join('');
export const seconds = () => Math.floor(Date.now() / 1000);
const sessionName = '__Host-ledger_session';

export function cookieValue(request, name) {
  const match = request.headers.get('Cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='));
  return match?.slice(name.length + 1);
}
export const cookie = (name, value, age) => `${name}=${value}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Lax`;
export const sessionCookie = (token, age) => cookie(sessionName, token, age);
export const sameOrigin = request => request.headers.get('Origin') === new URL(request.url).origin;
export const validToken = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);

export async function identity(db, token, kind) {
  if (!db || !validToken(token)) return null;
  return db.prepare(`
    SELECT account.id, password.username FROM ledger_credentials AS credential
    JOIN ledger_accounts AS account ON account.id = credential.account_id
    JOIN ledger_passwords AS password ON password.account_id = account.id
    WHERE credential.digest = ? AND credential.kind = ? AND credential.expires > ?
  `).bind(await digest(token), kind, seconds()).first();
}

export const session = (request, env) => identity(env.LEDGER_DB, cookieValue(request, sessionName), 'session');

export async function revokeSession(request, env) {
  const token = cookieValue(request, sessionName);
  if (env.LEDGER_DB && validToken(token)) {
    await env.LEDGER_DB.prepare("DELETE FROM ledger_credentials WHERE digest = ? AND kind = 'session'")
      .bind(await digest(token)).run();
  }
}
