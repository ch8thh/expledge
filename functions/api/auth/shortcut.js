import { digest, identity, json, randomToken, sameOrigin, seconds, session, validToken } from '../../auth.js';
import { shortcutCategoryPicker } from '../../../src/domain.js';

export async function onRequestPost({ request, env }) {
  const db = env.LEDGER_DB;
  if (!db) return json({ ok: false, error: 'Shortcut pairing is unavailable.' }, 503);
  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, error: 'Expected JSON.' }, 400); }
  const now = seconds();
  if (body?.action === 'redeem') {
    if (!validToken(body.code)) return json({ ok: false, error: 'Invalid pairing code.' }, 400);
    const token = randomToken();
    const tokenDigest = await digest(token);
    const pairDigest = await digest(body.code);
    // D1 batches are transactional: the conditional insert serializes concurrent redemptions.
    const [created] = await db.batch([
      db.prepare(`INSERT INTO ledger_credentials (digest, account_id, kind, expires)
        SELECT ?, pair.account_id, 'shortcut', ? FROM ledger_credentials AS pair
        WHERE pair.digest = ? AND pair.kind = 'pair' AND pair.expires > ?
        AND NOT EXISTS (SELECT 1 FROM ledger_credentials AS active
          WHERE active.account_id = pair.account_id AND active.kind = 'shortcut' AND active.expires > ?)`)
        .bind(tokenDigest, now + 365 * 86400, pairDigest, now, now),
      db.prepare(`DELETE FROM ledger_credentials WHERE kind = 'pair' AND account_id =
        (SELECT account_id FROM ledger_credentials WHERE digest = ? AND kind = 'shortcut')`).bind(tokenDigest)
    ]);
    if (created.meta.changes !== 1) return json({ ok: false, error: 'Pairing code is expired, already used, or the account is connected.' }, 400);
    const account = await identity(db, token, 'shortcut');
    if (!account) return json({ ok: false, error: 'This Expledge account is unavailable.' }, 401);
    const row = await db.prepare('SELECT settings FROM ledger_accounts WHERE id = ?').bind(account.id).first();
    return json({ ok: true, token, ...shortcutCategoryPicker(JSON.parse(row.settings)) });
  }
  if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid request origin.' }, 403);
  const account = await session(request, env);
  if (!account) return json({ ok: false, error: 'Sign in to manage Shortcuts.' }, 401);
  if (body?.accountId !== account.id) return json({ ok: false, error: 'Your session changed.' }, 409);
  if (body?.action === 'status') {
    const row = await db.prepare(`SELECT
      (SELECT COUNT(*) FROM ledger_credentials WHERE account_id = ? AND kind = 'shortcut' AND expires > ?) AS connections,
      (SELECT MAX(expires) FROM ledger_credentials WHERE account_id = ? AND kind = 'pair' AND expires > ?) AS pair_expires`)
      .bind(account.id, now, account.id, now).first();
    return json({ ok: true, state: row.connections ? 'connected' : row.pair_expires ? 'pending' : 'disconnected',
      connections: row.connections, expiresAt: row.connections ? null : row.pair_expires });
  }
  if (body?.action === 'cancel') {
    await db.prepare("DELETE FROM ledger_credentials WHERE account_id = ? AND kind = 'pair'").bind(account.id).run();
    return json({ ok: true });
  }
  if (body?.action === 'revoke') {
    await db.prepare("DELETE FROM ledger_credentials WHERE account_id = ? AND kind IN ('pair', 'shortcut')").bind(account.id).run();
    return json({ ok: true });
  }
  if (body?.action !== 'create') return json({ ok: false, error: 'Unknown pairing action.' }, 400);
  const code = randomToken();
  const expiresAt = now + 600;
  const [, created] = await db.batch([
    db.prepare("DELETE FROM ledger_credentials WHERE account_id = ? AND kind = 'pair' AND expires <= ?")
      .bind(account.id, now),
    db.prepare(`INSERT INTO ledger_credentials (digest, account_id, kind, expires)
      SELECT ?, ?, 'pair', ? WHERE NOT EXISTS
      (SELECT 1 FROM ledger_credentials WHERE account_id = ? AND kind IN ('pair', 'shortcut') AND expires > ?)`)
      .bind(await digest(code), account.id, expiresAt, account.id, now)
  ]);
  if (created.meta.changes !== 1) return json({ ok: false, error: 'Cancel the existing pairing code or disconnect the existing Shortcut first.' }, 409);
  return json({ ok: true, code, expiresAt });
}
