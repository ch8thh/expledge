import { seconds } from '../functions/auth.js';
import { gmailConfigured, scanGmail } from '../functions/gmail-sync.js';

export default {
  async scheduled(_, env) {
    if (!gmailConfigured(env)) return;
    const now = seconds();
    const due = await env.LEDGER_DB.prepare(`SELECT account_id FROM ledger_gmail
      WHERE next_at <= ? AND lease_until <= ? ORDER BY next_at LIMIT 1`).bind(now, now).first();
    if (due) await scanGmail(env, due.account_id);
  }
};
