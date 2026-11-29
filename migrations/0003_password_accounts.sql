CREATE TABLE ledger_passwords (
  account_id TEXT PRIMARY KEY REFERENCES ledger_accounts(id),
  username TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL
);

CREATE TABLE ledger_auth_attempts (
  bucket TEXT PRIMARY KEY,
  expires INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
CREATE INDEX ledger_auth_attempts_expires ON ledger_auth_attempts(expires);

CREATE TABLE ledger_account_restore (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  account_id TEXT NOT NULL REFERENCES ledger_accounts(id)
);

DELETE FROM ledger_credentials WHERE account_id LIKE 'google:%';
