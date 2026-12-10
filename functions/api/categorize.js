import { json, sameOrigin, session } from '../auth.js';
import { allowAttempt } from '../password.js';
import { categoryNames } from '../../src/domain.js';
import { suggestCategories } from '../categorization.js';

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Invalid request origin.' }, 403);
  const account = await session(request, env);
  const body = await request.json().catch(() => null);
  if (!account || body?.accountId !== account.id) return json({ error: 'Log in to Expledge first.' }, 401);
  if (!env.GEMINI_API_KEY) return json({ error: 'AI categorization is not configured.' }, 503);
  if (!Array.isArray(body.merchants) || !body.merchants.length || body.merchants.length > 40 ||
    body.merchants.some(value => typeof value !== 'string' || value.length > 180)) return json({ error: 'Send up to 40 merchant names.' }, 400);
  const db = env.LEDGER_DB;
  if (!await allowAttempt(db, 'ai-import', account.id, 30, 3600)) return json({ error: 'AI categorization limit reached. You can still review and import manually.' }, 429);
  const saved = await db.prepare('SELECT settings, rules FROM ledger_accounts WHERE id = ?').bind(account.id).first();
  const names = categoryNames(JSON.parse(saved.settings));
  const rules = JSON.parse(saved.rules);
  try {
    return json({ ok: true, categories: await suggestCategories(env, names, rules, body.merchants) });
  } catch {
    return json({ error: 'AI suggestions are unavailable. You can still review and import manually.' }, 503);
  }
}
