import { apply, cleanCategoryName, defaults, normalize, parseShortcut, resolveCategory, shortcutCategoryPicker, structuredShortcut, validCategoryName, validTime, validBalancePinSetting } from '../../src/domain.js';

import { identity, json as send, sameOrigin, session } from '../auth.js';

const retry = () => send({ ok: false, retry: true, error: 'Ledger sync is unavailable. Changes stay queued.' }, 503);

function shortcutOperation(body, data, deleted) {
  let entries = [body];
  if (body.action === 'shortcutBatch') {
    if (typeof body.queue !== 'string' || body.queue.length > 250000) throw new Error('Invalid shortcut queue.');
    entries = body.queue.split(/\r?\n/).filter(line => line.trim()).map((line, index) => {
      if (line.startsWith('v2:')) {
        try {
          const bytes = Uint8Array.from(atob(line.slice(3)), char => char.charCodeAt(0));
          const entry = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('Invalid entry');
          return { ...entry, structured: true };
        } catch { throw new Error('Invalid outbox row ' + (index + 1) + '.'); }
      }
      const match = /^([^|]+)\|([^|]+)\|(.+)$/.exec(line);
      if (!match) throw new Error('Invalid outbox row ' + (index + 1) + '.');
      return { id: match[1], timestamp: match[2], line: match[3] };
    });
  }
  const known = new Set(data.transactions.map(row => row.id));
  const rows = [];
  let settings = data.settings;
  for (const entry of entries) {
    if (typeof entry.id !== 'string' || !/^[\w-]{8,100}$/.test(entry.id)) throw new Error('A stable entry ID is required.');
    if (known.has(entry.id) || deleted.has(entry.id)) continue;
    const time = new Date(entry.timestamp || Date.now());
    if (!Number.isFinite(time.getTime())) throw new Error('Invalid entry timestamp.');
    if (entry.structured || Object.hasOwn(entry, 'amount')) {
      const result = structuredShortcut(entry, time.toISOString(), settings);
      if (result.addCategory) {
        settings = { ...settings, customCategories: [...(settings.customCategories ?? []), result.addCategory] };
      }
      rows.push(result.row);
    } else if (typeof entry.line === 'string') {
      rows.push(parseShortcut(entry.line, entry.id, time.toISOString(), data.rules));
    } else {
      throw new Error('Missing Shortcut entry.');
    }
    known.add(entry.id);
  }
  return { rows, customCategories: settings.customCategories, newCredits: rows.filter(row => row.type === 'credit') };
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
  if (operation.settings && Object.hasOwn(operation.settings, 'balancePin') && !validBalancePinSetting(operation.settings.balancePin)) {
    throw new Error('Invalid balance PIN settings.');
  }
  const updates = operation.settings?.categoryBudgets
    ? { ...operation.settings, categoryBudgets: Object.fromEntries(Object.entries(operation.settings.categoryBudgets)
      .map(([name, amount]) => [resolveCategory(settings, name), amount])
      .filter(([name]) => name)) }
    : operation.settings;
  return { ...operation, settings: updates, addCategory, deleteTransaction, rule, rows: activeRows, newCredits };
}

export async function readLedger(db, accountId) {
  const [state, transactions] = await db.batch([
    db.prepare('SELECT version, settings, rules FROM ledger_accounts WHERE id = ? AND EXISTS (SELECT 1 FROM ledger_passwords WHERE account_id = ledger_accounts.id)').bind(accountId),
    db.prepare('SELECT id, body FROM ledger_account_transactions WHERE account_id = ? ORDER BY rowid').bind(accountId)
  ]);
  const row = state.results[0];
  if (!row) return null;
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

export async function writeLedger(db, accountId, version, before, after, alert) {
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
  const state = `EXISTS (SELECT 1 FROM ledger_accounts WHERE id = ? AND version = ?
    AND EXISTS (SELECT 1 FROM ledger_passwords WHERE account_id = ledger_accounts.id))`;
  const pending = alert
    ? " AND EXISTS (SELECT 1 FROM ledger_bank_alerts WHERE account_id = ? AND id = ? AND state = 'pending')"
    : '';
  const connected = alert?.connection
    ? ' AND EXISTS (SELECT 1 FROM ledger_gmail WHERE account_id = ? AND connection_id = ?)'
    : '';
  const guard = [accountId, version, ...(alert ? [accountId, alert.id] : []),
    ...(alert?.connection ? [accountId, alert.connection] : [])];
  // The account version, review state, and connection guard share one atomic batch.
  for (let index = 0; index < entries.length; index += 25) {
    statements.push(db.prepare(`
      INSERT INTO ledger_account_transactions (account_id, id, body)
      SELECT ?, value ->> 0, value ->> 1 FROM json_each(?)
      WHERE ${state}${pending}${connected}
      ON CONFLICT (account_id, id) DO UPDATE SET body = excluded.body
    `).bind(accountId, JSON.stringify(entries.slice(index, index + 25)), ...guard));
  }
  let resolutionSql = '';
  let resolutionArgs = [];
  if (alert) {
    const resolution = 'done:' + crypto.randomUUID();
    statements.push(db.prepare(`UPDATE ledger_bank_alerts SET state = ?, entry = NULL
      WHERE account_id = ? AND id = ? AND ${state}${pending}${connected}`)
      .bind(resolution, accountId, alert.id, ...guard));
    resolutionSql = ' AND EXISTS (SELECT 1 FROM ledger_bank_alerts WHERE account_id = ? AND id = ? AND state = ?)';
    resolutionArgs = [accountId, alert.id, resolution];
  }
  statements.push(db.prepare(`
    UPDATE ledger_accounts SET version = version + 1, settings = ?, rules = ?
    WHERE id = ? AND version = ? AND EXISTS (SELECT 1 FROM ledger_passwords WHERE account_id = ledger_accounts.id)${resolutionSql}
  `).bind(JSON.stringify(after.settings), JSON.stringify(after.rules), accountId, version, ...resolutionArgs));
  return (await db.batch(statements)).at(-1).meta.changes === 1;
}

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); }
  catch { return send({ ok: false, error: 'Expected JSON.' }, 400); }
  if (!env.LEDGER_DB) return retry();
  const shortcut = ['shortcut', 'shortcutBatch', 'shortcutCategories'].includes(body?.action);
  if (!shortcut && !['read', 'mutate'].includes(body?.action)) {
    return send({ ok: false, error: 'Unknown operation.' }, 400);
  }
  try {
    if (!shortcut && !sameOrigin(request)) return send({ ok: false, error: 'Invalid request origin.' }, 403);
    const account = shortcut ? await identity(env.LEDGER_DB, body.token, 'shortcut') : await session(request, env);
    if (!account) return send({ ok: false, error: shortcut ? 'Pair this Shortcut in Ledger Settings.' : 'Sign in to Ledger.' }, 401);
    if (!shortcut && body.accountId !== account.id) return send({ ok: false, error: 'Your session changed.' }, 409);
    if (body.action === 'shortcutCategories') {
      const row = await env.LEDGER_DB.prepare('SELECT settings FROM ledger_accounts WHERE id = ?').bind(account.id).first();
      return send({ ok: true, ...shortcutCategoryPicker(JSON.parse(row.settings)) });
    }
    for (let attempt = 0; attempt < 4; attempt++) {
      const current = await readLedger(env.LEDGER_DB, account.id);
      if (!current) return send({ ok: false, error: 'Sign in to Ledger.' }, 401);
      const { version, data, deleted } = current;
      if (body.action === 'read') return send({ ok: true, data });
      let operation;
      try {
        operation = shortcut ? shortcutOperation(body, data, deleted) : browserOperation(body.operation, data, deleted);
      } catch (error) {
        return send({ ok: false, error: error.message }, 400);
      }
      if (shortcut && !operation.rows.length) return send({ ok: true, accepted: 0, ...shortcutCategoryPicker(data.settings) });
      const updated = apply(data, operation);
      if (shortcut && operation.customCategories !== undefined) {
        updated.settings = { ...updated.settings, customCategories: operation.customCategories };
      }
      if (await writeLedger(env.LEDGER_DB, account.id, version, data, updated)) {
        return send(shortcut ? { ok: true, accepted: operation.rows.length, ...shortcutCategoryPicker(updated.settings) } : { ok: true, data: updated });
      }
    }
    return retry();
  } catch {
    return retry();
  }
}
