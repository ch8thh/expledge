export const json = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store' }
});

export const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)),
  byte => byte.toString(16).padStart(2, '0')).join('');
export const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
  byte => byte.toString(16).padStart(2, '0')).join('');
export const seconds = () => Math.floor(Date.now() / 1000);
const sessionName = '__Host-ledger_session';
export const oauthCookie = '__Host-ledger_oauth';

export function cookieValue(request, name) {
  const match = request.headers.get('Cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='));
  return match?.slice(name.length + 1);
}
export const cookie = (name, value, age) => `${name}=${value}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Lax`;
export const sessionCookie = (token, age) => cookie(sessionName, token, age);
export const redirect = (location, cookies = []) => {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 303, headers });
};
export const configured = env => Boolean(env.LEDGER_DB && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.LEDGER_ORIGIN);
export const sameOrigin = request => request.headers.get('Origin') === new URL(request.url).origin;
export const validToken = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);

export async function identity(db, token, kind) {
  if (!db || !validToken(token)) return null;
  return db.prepare(`
    SELECT account.id, account.email FROM ledger_credentials AS credential
    JOIN ledger_accounts AS account ON account.id = credential.account_id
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

export async function openAccount(db, profile, legacyEmail) {
  const accountId = 'google:' + profile.sub;
  await db.prepare(`INSERT INTO ledger_accounts (id, email) VALUES (?, ?)
    ON CONFLICT (id) DO UPDATE SET email = excluded.email`).bind(accountId, profile.email).run();
  if (legacyEmail && profile.email.toLowerCase() === legacyEmail.trim().toLowerCase()) {
    // The claim marker and copy commit together. Existing personal data stays available for backup.
    const available = 'NOT EXISTS (SELECT 1 FROM ledger_legacy_claim) AND EXISTS (SELECT 1 FROM ledger_accounts WHERE id = ? AND version = 0)';
    await db.batch([
      db.prepare(`INSERT INTO ledger_account_transactions (account_id, id, body)
        SELECT ?, id, body FROM ledger_transactions WHERE ${available}
        ON CONFLICT (account_id, id) DO NOTHING`).bind(accountId, accountId),
      db.prepare(`UPDATE ledger_accounts SET settings = (SELECT settings FROM ledger_state WHERE id = 1),
        rules = (SELECT rules FROM ledger_state WHERE id = 1) WHERE id = ? AND ${available}`).bind(accountId, accountId),
      db.prepare(`INSERT INTO ledger_legacy_claim (id, account_id)
        SELECT 1, ? WHERE ${available}`).bind(accountId, accountId)
    ]);
  }
  return accountId;
}
