import { apply, cleanCategoryName, defaults, normalize, parseShortcut, resolveCategory, validCategoryName, validTime } from '../../src/domain.js';

const send = (payload, status = 200) => Response.json(payload, {
  status, headers: { 'Cache-Control': 'no-store' }
});
const retry = () => send({ ok: false, retry: true, error: 'Ledger sync is unavailable. Changes stay queued.' }, 503);

async function authorized(key, secret) {
  if (typeof key !== 'string' || !key || key.length > 1024 || !secret) return false;
  const encode = value => new TextEncoder().encode(value);
  const [actual, expected] = await Promise.all([key, secret].map(async value =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', encode(value)))));
  return actual.reduce((difference, byte, index) => difference | (byte ^ expected[index]), 0) === 0;
}

function shortcutOperation(body, data, deleted) {
  let entries = [body];
  if (body.action === 'shortcutBatch') {
    if (typeof body.queue !== 'string' || body.queue.length > 250000) throw new Error('Invalid shortcut queue.');
    entries = body.queue.split(/\r?\n/).filter(line => line.trim()).map((line, index) => {
      const match = /^([^|]+)\|([^|]+)\|(.+)$/.exec(line);
      if (!match) throw new Error('Invalid outbox row ' + (index + 1) + '.');
      return { id: match[1], timestamp: match[2], line: match[3] };
    });
  }
  const known = new Set(data.transactions.map(row => row.id));
  const rows = [];
  for (const entry of entries) {
    if (typeof entry.id !== 'string' || !/^[\w-]{8,100}$/.test(entry.id)) throw new Error('A stable entry ID is required.');
    if (known.has(entry.id) || deleted.has(entry.id)) continue;
    const time = new Date(entry.timestamp || Date.now());
    if (!Number.isFinite(time.getTime())) throw new Error('Invalid entry timestamp.');
    rows.push(parseShortcut(entry.line, entry.id, time.toISOString(), data.rules));
    known.add(entry.id);
  }
  return { rows, newCredits: rows.filter(row => row.type === 'credit') };
}

function browserOperation(operation, data, deleted) {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation)) throw new Error('Missing update.');
  const deleteTransaction = operation.deleteTransaction ?? (
    data.transactions.some(row => row.id === operation.deleteExpense && row.type === 'debit') ? operation.deleteExpense : undefined
  );
  if (deleteTransaction != null && typeof deleteTransaction !== 'string') throw new Error('Invalid transaction ID.');
  const addCategory = cleanCategoryName(operation.addCategory);
  if (operation.addCategory != null && !validCategoryName(addCategory)) throw new Error('Invalid category name.');
  const settings = data.settings;
  const rows = operation.rows ?? [];
  if (!Array.isArray(rows)) throw new Error('Invalid transactions.');
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || !row.id || !/^\d{4}-\d\d-\d\d$/.test(row.date)
      || !['debit', 'credit', 'self_transfer'].includes(row.type) || !resolveCategory(settings, row.category)
      || !Number.isFinite(row.amount) || row.amount <= 0 || typeof row.timestamp !== 'string'
      || (row.time != null && !validTime(row.time))
      || typeof row.merchant !== 'string' || typeof row.rawNarration !== 'string'
      || (row.myShareAmount != null && (!Number.isFinite(row.myShareAmount) || row.myShareAmount < 0 || row.myShareAmount > row.amount))) {
      throw new Error('Invalid transaction.');
    }
  }
  const rule = operation.rule && { ...operation.rule, category: resolveCategory(settings, operation.rule.category) };
  if (rule && (!normalize(rule.keyword) || !rule.category)) throw new Error('Invalid rule.');
  const ids = new Set(data.transactions.map(row => row.id));
  const hashes = new Set(data.transactions.map(row => row.hash));
  const newCredits = [];
  const activeRows = rows.filter(row => !deleted.has(row.id) && row.id !== deleteTransaction)
    .map(row => ({ ...row, category: resolveCategory(settings, row.category) }));
  for (const row of activeRows) {
    if (row.type === 'credit' && !ids.has(row.id) && !(row.source === 'statement' && hashes.has(row.hash))) newCredits.push(row);
    ids.add(row.id);
    hashes.add(row.hash);
  }
  const updates = operation.settings?.categoryBudgets
    ? { ...operation.settings, categoryBudgets: Object.fromEntries(Object.entries(operation.settings.categoryBudgets)
      .map(([name, amount]) => [resolveCategory(settings, name), amount])
      .filter(([name]) => name)) }
    : operation.settings;
  return { ...operation, settings: updates, addCategory, deleteTransaction, rule, rows: activeRows, newCredits };
}

async function readLedger(db) {
  const [state, transactions] = await db.batch([
    db.prepare('SELECT version, settings, rules FROM ledger_state WHERE id = 1'),
    db.prepare('SELECT id, body FROM ledger_transactions ORDER BY rowid')
  ]);
  const row = state.results[0];
  return {
    version: row.version,
    deleted: new Set(transactions.results.filter(item => item.body === 'null').map(item => item.id)),
    data: {
      settings: { ...defaults, ...JSON.parse(row.settings) },
      rules: JSON.parse(row.rules),
      transactions: transactions.results.map(item => JSON.parse(item.body)).filter(Boolean)
    }
  };
}

async function writeLedger(db, version, before, after) {
  const original = new Map(before.transactions.map(row => [row.id, row]));
  const changed = after.transactions.filter(row => row !== original.get(row.id) &&
    JSON.stringify(row) !== JSON.stringify(original.get(row.id)));
  const active = new Set(after.transactions.map(row => row.id));
  const entries = changed.map(row => [row.id, JSON.stringify(row)]);
  // Keep the stable ID so a retried Shortcut or browser write cannot restore a deletion.
  for (const id of original.keys()) {
    if (!active.has(id)) entries.push([id, 'null']);
  }
  const statements = [];
  // Every write shares the same version guard in a single atomic D1 batch.
  // If a concurrent request won, this entire batch becomes a no-op.
  for (let index = 0; index < entries.length; index += 25) {
    const chunk = entries.slice(index, index + 25);
    statements.push(db.prepare(`
      INSERT INTO ledger_transactions (id, body)
      SELECT value ->> 0, value ->> 1 FROM json_each(?)
      WHERE (SELECT version FROM ledger_state WHERE id = 1) = ?
      ON CONFLICT (id) DO UPDATE SET body = excluded.body
    `).bind(JSON.stringify(chunk), version));
  }
  statements.push(db.prepare(`
    UPDATE ledger_state SET version = version + 1, settings = ?, rules = ?
    WHERE id = 1 AND version = ?
  `).bind(JSON.stringify(after.settings), JSON.stringify(after.rules), version));
  return (await db.batch(statements)).at(-1).meta.changes === 1;
}

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); }
  catch { return send({ ok: false, error: 'Expected JSON.' }, 400); }
  if (!env.LEDGER_DB || !env.LEDGER_TRACKER_KEY) return retry();
  if (!await authorized(body?.key, env.LEDGER_TRACKER_KEY)) {
    return send({ ok: false, error: 'Invalid tracker key.' }, 401);
  }
  const shortcut = ['shortcut', 'shortcutBatch'].includes(body.action);
  if (!shortcut && !['read', 'mutate'].includes(body.action)) {
    return send({ ok: false, error: 'Unknown operation.' }, 400);
  }
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const { version, data, deleted } = await readLedger(env.LEDGER_DB);
      if (body.action === 'read') return send({ ok: true, data });
      let operation;
      try {
        operation = shortcut ? shortcutOperation(body, data, deleted) : browserOperation(body.operation, data, deleted);
      } catch (error) {
        return send({ ok: false, error: error.message }, 400);
      }
      if (shortcut && !operation.rows.length) return send({ ok: true, accepted: 0 });
      const updated = apply(data, operation);
      if (await writeLedger(env.LEDGER_DB, version, data, updated)) {
        return send(shortcut ? { ok: true, accepted: operation.rows.length } : { ok: true, data: updated });
      }
    }
    return retry();
  } catch {
    return retry();
  }
}
