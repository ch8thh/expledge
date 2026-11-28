import { readFileSync } from 'node:fs';

const { ok, data } = JSON.parse(readFileSync(0, 'utf8'));
if (!ok || !Array.isArray(data?.transactions) || !Array.isArray(data?.rules) ||
  !data?.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
  throw new Error('Expected a successful response from the old Ledger read API.');
}
const ids = new Set();
for (const row of data.transactions) {
  if (typeof row?.id !== 'string' || !row.id || ids.has(row.id)) throw new Error('Missing or duplicate transaction ID.');
  ids.add(row.id);
}
const literal = value => "'" + value.replaceAll("'", "''") + "'";
const unused = '(SELECT version FROM ledger_state WHERE id = 1) = 0';
for (const row of data.transactions) {
  console.log(`INSERT INTO ledger_transactions (id, body)
SELECT ${literal(row.id)}, ${literal(JSON.stringify(row))} WHERE ${unused}
ON CONFLICT (id) DO UPDATE SET body = excluded.body;`);
}
console.log(`UPDATE ledger_state SET settings = ${literal(JSON.stringify(data.settings))},
rules = ${literal(JSON.stringify(data.rules))}, version = 1 WHERE id = 1 AND version = 0;`);
