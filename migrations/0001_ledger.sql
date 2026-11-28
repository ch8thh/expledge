CREATE TABLE ledger_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL DEFAULT 0,
  settings TEXT NOT NULL DEFAULT '{}',
  rules TEXT NOT NULL DEFAULT '[]'
);

INSERT INTO ledger_state (id) VALUES (1);

CREATE TABLE ledger_transactions (
  id TEXT PRIMARY KEY,
  body TEXT NOT NULL
);
