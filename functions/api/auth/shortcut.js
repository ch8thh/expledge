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
    const pairDigest = await digest(body.code);
    const [created] = await db.batch([
      db.prepare(`INSERT INTO ledger_credentials (digest, account_id, kind, expires)
        SELECT ?, account_id, 'shortcut', ? FROM ledger_credentials
        WHERE digest = ? AND kind = 'pair' AND expires > ?`)
        .bind(await digest(token), now + 365 * 86400, pairDigest, now),
      db.prepare("DELETE FROM ledger_credentials WHERE digest = ? AND kind = 'pair'").bind(pairDigest)
    ]);
    if (created.meta.changes !== 1) return json({ ok: false, error: 'Pairing code is expired or already used.' }, 400);
    const account = await identity(db, token, 'shortcut');
    if (!account) return json({ ok: false, error: 'This Expledge account is unavailable.' }, 401);
    const row = await db.prepare('SELECT settings FROM ledger_accounts WHERE id = ?').bind(account.id).first();
    return json({ ok: true, token, ...shortcutCategoryPicker(JSON.parse(row.settings)) });
  }
  if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid request origin.' }, 403);
  const account = await session(request, env);
  if (!account) return json({ ok: false, error: 'Sign in to manage Shortcuts.' }, 401);
  if (body?.accountId !== account.id) return json({ ok: false, error: 'Your session changed.' }, 409);
  if (body?.action === 'revoke') {
    await db.prepare("DELETE FROM ledger_credentials WHERE account_id = ? AND kind IN ('pair', 'shortcut')").bind(account.id).run();
    return json({ ok: true });
  }
  if (body?.action !== 'create') return json({ ok: false, error: 'Unknown pairing action.' }, 400);
  const code = randomToken();
  await db.batch([
    db.prepare("DELETE FROM ledger_credentials WHERE account_id = ? AND kind = 'pair'").bind(account.id),
    db.prepare("INSERT INTO ledger_credentials (digest, account_id, kind, expires) VALUES (?, ?, 'pair', ?)")
      .bind(await digest(code), account.id, now + 600)
  ]);
  return json({ ok: true, code });
}
