import { cookieValue, digest, json, sameOrigin, session, sessionCookie, validToken } from '../../auth.js';
import { allowAttempt, equalHash, hashPassword, validPassword } from '../../password.js';

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid request origin.' }, 403);
  const account = await session(request, env);
  if (!account) return json({ ok: false, error: 'Log in to Ledger first.' }, 401);
  const body = await request.json().catch(() => null);
  if (body?.accountId !== account.id) return json({ ok: false, error: 'Your session changed.' }, 409);
  if (!validPassword(body.password)) return json({ ok: false, error: 'Enter your account password.' }, 400);

  const db = env.LEDGER_DB;
  try {
    if (!await allowAttempt(db, 'delete-account', account.id, 5, 900)) {
      return json({ ok: false, error: 'Too many attempts. Try again in 15 minutes.' }, 429);
    }
    const stored = await db.prepare('SELECT salt, hash FROM ledger_passwords WHERE account_id = ?').bind(account.id).first();
    if (!stored || !equalHash(await hashPassword(body.password, stored.salt), stored.hash)) {
      return json({ ok: false, error: 'Incorrect password.' }, 403);
    }

    const token = cookieValue(request, '__Host-ledger_session');
    if (!validToken(token)) return json({ ok: false, error: 'Log in to Ledger first.' }, 401);
    const id = account.id;
    const live = `EXISTS (SELECT 1 FROM ledger_credentials WHERE digest = ? AND account_id = ?
      AND kind = 'session' AND expires > unixepoch())`;
    const guard = [await digest(token), id];
    const linked = `EXISTS (SELECT 1 FROM ledger_account_restore WHERE account_id = ledger_accounts.id)
      OR EXISTS (SELECT 1 FROM ledger_legacy_claim WHERE account_id = ledger_accounts.id)`;
    const [, , , , , , revoked] = await db.batch([
      db.prepare(`DELETE FROM ledger_account_transactions WHERE account_id = ? AND ${live}`).bind(id, ...guard),
      db.prepare(`DELETE FROM ledger_auth_attempts WHERE bucket IN (?, ?) AND ${live}`).bind(
        await digest('delete-account:' + id), await digest('login-account:' + account.username), ...guard),
      db.prepare(`DELETE FROM ledger_gmail WHERE account_id = ? AND ${live}`).bind(id, ...guard),
      db.prepare(`DELETE FROM ledger_bank_alerts WHERE account_id = ? AND ${live}`).bind(id, ...guard),
      // Keep only an anonymous marker for a consumed restore code.
      db.prepare(`UPDATE ledger_accounts SET email = '', settings = '{}', rules = '[]', version = version + 1
        WHERE id = ? AND (${linked}) AND ${live}`).bind(id, ...guard),
      db.prepare(`DELETE FROM ledger_passwords WHERE account_id = ? AND ${live}`).bind(id, ...guard),
      db.prepare(`DELETE FROM ledger_credentials WHERE account_id = ? AND ${live}`).bind(id, ...guard),
      db.prepare(`DELETE FROM ledger_accounts WHERE id = ? AND NOT (${linked})
        AND NOT EXISTS (SELECT 1 FROM ledger_passwords WHERE account_id = ?)`).bind(id, id)
    ]);
    if (!revoked.meta.changes) {
      return json({ ok: false, error: 'Your session changed. Log in and try again.' }, 409);
    }
    const response = json({ ok: true });
    response.headers.append('Set-Cookie', sessionCookie('', 0));
    return response;
  } catch {
    return json({ ok: false, error: 'Could not delete the account. Try again shortly.' }, 503);
  }
}
