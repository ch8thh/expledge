import { digest, json, randomToken, sameOrigin, seconds, sessionCookie } from '../../auth.js';
import { allowAttempt, equalHash, hashPassword, usernamePattern, validPassword } from '../../password.js';

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Invalid request origin.' }, 403);
  const db = env.LEDGER_DB;
  if (!db) return json({ error: 'Account service is unavailable.' }, 503);
  let body;
  try { body = await request.json(); }
  catch { return json({ error: 'Enter a username and password.' }, 400); }
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = body?.password;
  const signup = body?.action === 'signup';
  if (!signup && body?.action !== 'login') return json({ error: 'Unknown account action.' }, 400);
  if (!usernamePattern.test(username) || !validPassword(password)) {
    return json({ error: signup ? 'Use a 3–30 character username and a password of 12–128 characters.' : 'Incorrect username or password.' }, 400);
  }
  const limited = () => json({ error: 'Too many attempts. Try again in 15 minutes.' }, 429);
  const ip = env.EXPLEDGE_GATEWAY_MODE ? request.headers.get('x-expledge-client-ip') : (request.headers.get('CF-Connecting-IP') || 'local');
  if (!ip) return json({ error: 'Account service is unavailable.' }, 503);
  try {
    if (!await allowAttempt(db, signup ? 'signup-ip' : 'login-ip', ip, signup ? 8 : 30, 900)) return limited();
    if (!signup && !await allowAttempt(db, 'login-account', username, 10, 900)) return limited();
    await db.prepare('DELETE FROM ledger_auth_attempts WHERE expires <= ?').bind(seconds()).run();

    const stored = await db.prepare('SELECT account_id, salt, hash FROM ledger_passwords WHERE username = ?').bind(username).first();
    if (signup && stored) return json({ error: 'That username is taken.' }, 409);
    const salt = stored?.salt ?? randomToken();
    const hash = await hashPassword(password, salt);
    if (!signup && (!stored || !equalHash(hash, stored.hash))) return json({ error: 'Incorrect username or password.' }, 401);

    const id = stored?.account_id ?? 'local:' + crypto.randomUUID();
    const token = randomToken();
    const lifetime = 30 * 86400;
    const statements = [
      db.prepare('DELETE FROM ledger_credentials WHERE expires <= ?').bind(seconds()),
      db.prepare(`INSERT INTO ledger_credentials (digest, account_id, kind, expires)
        SELECT ?, ?, 'session', ? WHERE EXISTS (SELECT 1 FROM ledger_passwords WHERE account_id = ? AND hash = ?)`)
        .bind(await digest(token), id, seconds() + lifetime, id, hash)
    ];
    if (signup) statements.unshift(
      db.prepare('INSERT INTO ledger_accounts (id, email) VALUES (?, ?)').bind(id, username),
      db.prepare('INSERT INTO ledger_passwords (account_id, username, salt, hash) VALUES (?, ?, ?, ?)').bind(id, username, salt, hash)
    );
    try {
      const results = await db.batch(statements);
      if (results.at(-1).meta.changes !== 1) return json({ error: 'Incorrect username or password.' }, 401);
    }
    catch (error) {
      if (signup && await db.prepare('SELECT username FROM ledger_passwords WHERE username = ?').bind(username).first()) {
        return json({ error: 'That username is taken.' }, 409);
      }
      throw error;
    }
    const response = json({ ok: true, account: { id, username } }, signup ? 201 : 200);
    response.headers.append('Set-Cookie', sessionCookie(token, lifetime));
    return response;
  } catch (error) {
    console.warn('Expledge password authentication failed', error.name);
    return json({ error: 'Account service is unavailable. Try again shortly.' }, 503);
  }
}
