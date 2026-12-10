import { digest, json, sameOrigin, session, validToken } from '../../auth.js';
import { equalHash } from '../../password.js';

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Invalid request origin.' }, 403);
  const account = await session(request, env);
  if (!account) return json({ error: 'Log in to Expledge first.' }, 401);
  const body = await request.json().catch(() => null);
  if (body?.accountId !== account.id) return json({ error: 'Your session changed.' }, 409);
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!validToken(code) || !env.LEDGER_OWNER_CLAIM_CODE ||
      !equalHash(await digest(code), await digest(env.LEDGER_OWNER_CLAIM_CODE))) {
    return json({ error: 'Invalid restore code.' }, 403);
  }
  const db = env.LEDGER_DB;
  const id = account.id;
  const source = '(SELECT account_id FROM ledger_legacy_claim WHERE id = 1)';
  const unclaimed = 'NOT EXISTS (SELECT 1 FROM ledger_account_restore)';
  const empty = 'EXISTS (SELECT 1 FROM ledger_accounts WHERE id = ? AND version = 0)';
  const [, , updated] = await db.batch([
    db.prepare(`INSERT INTO ledger_account_transactions (account_id, id, body)
      SELECT ?, id, body FROM ledger_transactions WHERE ${source} IS NULL AND ${empty} AND ${unclaimed}
      UNION ALL
      SELECT ?, id, body FROM ledger_account_transactions WHERE account_id = ${source} AND ${empty} AND ${unclaimed}`)
      .bind(id, id, id, id),
    db.prepare(`UPDATE ledger_accounts SET settings = COALESCE((SELECT settings FROM ledger_accounts WHERE id = ${source}),
      (SELECT settings FROM ledger_state WHERE id = 1)), rules = COALESCE((SELECT rules FROM ledger_accounts WHERE id = ${source}),
      (SELECT rules FROM ledger_state WHERE id = 1)) WHERE id = ? AND version = 0 AND ${unclaimed}`).bind(id),
    db.prepare(`INSERT INTO ledger_account_restore (id, account_id) SELECT 1, ? WHERE ${empty} AND ${unclaimed}`).bind(id, id)
  ]);
  return updated.meta.changes === 1 ? json({ ok: true })
    : json({ error: 'Restore requires an unused code and a new Expledge account.' }, 409);
}
