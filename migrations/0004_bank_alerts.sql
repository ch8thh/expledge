CREATE TABLE ledger_gmail (
  account_id TEXT PRIMARY KEY REFERENCES ledger_accounts(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL,
  mailbox_id TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  senders TEXT NOT NULL,
  ai_categories INTEGER NOT NULL DEFAULT 0,
  since INTEGER NOT NULL,
  until_time INTEGER,
  page_token TEXT,
  next_at INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT '',
  last_scan INTEGER
);
CREATE INDEX ledger_gmail_due ON ledger_gmail(next_at, lease_until);

CREATE TABLE ledger_bank_alerts (
  account_id TEXT NOT NULL REFERENCES ledger_accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  entry TEXT,
  state TEXT NOT NULL DEFAULT 'pending',
  created INTEGER NOT NULL,
  PRIMARY KEY (account_id, id)
);
CREATE INDEX ledger_bank_alerts_pending ON ledger_bank_alerts(account_id, state, created);
