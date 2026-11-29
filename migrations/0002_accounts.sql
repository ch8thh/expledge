CREATE TABLE ledger_accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  settings TEXT NOT NULL DEFAULT '{}',
  rules TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE ledger_account_transactions (
  account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
  id TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (account_id, id)
);

CREATE TABLE ledger_credentials (
  digest TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
  kind TEXT NOT NULL CHECK (kind IN ('session', 'pair', 'shortcut')),
  expires INTEGER NOT NULL
);
CREATE INDEX ledger_credentials_account ON ledger_credentials(account_id, kind);
CREATE INDEX ledger_credentials_expires ON ledger_credentials(expires);
CREATE TABLE ledger_legacy_claim (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  account_id TEXT NOT NULL REFERENCES ledger_accounts(id)
);
