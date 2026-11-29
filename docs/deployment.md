# Deploy Ledger

## Configure D1

Create a D1 database and set its name and ID in both Wrangler configs. Keep the binding named `LEDGER_DB`. Set the Pages project name in `wrangler.jsonc` and update `LEDGER_ORIGIN` in both configs to your public URL. Set the Worker name in `wrangler.gmail.jsonc` if you plan to enable scheduled Gmail scans. Substitute your database name in the migration command.

```sh
npx wrangler d1 migrations apply YOUR_D1_DATABASE --remote
```

For an existing deployment with pre-account Ledger records, optionally set `LEDGER_OWNER_CLAIM_CODE` as an encrypted Cloudflare Pages secret to a random 64-character lowercase hex value. The owner creates a new account, opens `/?restore=1`, and enters the code in Settings before logging transactions. The code works once and copies the previous ledger into that account. Share it privately with the owner.

## Deploy on Cloudflare Pages

Connect the repository to a Cloudflare Pages project. Set the build command to `npm run build` and the output directory to `dist`. Open the app and choose **Create an account** or **Log in**. Sync starts automatically after login. Keep the account password somewhere safe. Self-service password recovery is unavailable.

## Statement AI and Gmail bank alerts

Use **Settings & Rules → Import bank statement → Review import → Review categories** to ask Gemini for suggestions or edit categories yourself. Ledger keeps existing rule matches and only sends cleaned merchant names and category labels. A missing key or failed request leaves manual import available.

Under **Settings & Rules → Gmail bank alerts**, connect Gmail, enter up to five exact bank alert sender addresses, and choose a lookback period. Scans continue on a scheduled Worker while Ledger is closed. Review uncertain matches in Settings. Matching alerts can enrich existing transactions. When importing a statement later, reconcile a matching Gmail transaction instead of creating a second record.

Gmail access is read-only. Ledger parses messages from the selected inbox senders, stores only the extracted transaction details and a hashed message identifier, and encrypts the refresh token with an account-bound encryption key. Disconnecting stops scans and clears pending alerts. Previously recorded transactions remain in Ledger and can be deleted from history. Deleting the Ledger account also clears the Gmail connection, alert queue, and processed markers. Ledger’s use of information received from Gmail adheres to the [Google Workspace User Data Policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy), including Limited Use requirements.

### Configure integration credentials

- Apply the D1 migrations using the Pages configuration before deploying.
- For AI suggestions, set the Cloudflare Pages secret `GEMINI_API_KEY`. Use a project whose service terms permit processing this data. Do not use Gemini's unpaid tier for personal financial data. `GEMINI_MODEL` optionally overrides the default.
- Enable the Gmail API in a Google Cloud project. Create or update a web OAuth client with `https://ledger-expense-tracker.pages.dev/api/gmail/callback` as the authorized redirect URI for the hosted app. For your own deployment, use its origin with the same callback path. Configure its audience and the `gmail.readonly` scope. Google may require restricted-scope verification, including a security assessment where applicable, before public rollout.
- Set encrypted secrets `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, and `GMAIL_TOKEN_SECRET` on both Pages and the scheduled Worker. Use the same independently generated 64-character lowercase hexadecimal token secret in both. Changing it requires reconnecting Gmail.
- Deploy the scheduled Worker using `npx wrangler deploy --config wrangler.gmail.jsonc`. The Worker checks for due connections once a minute. Each scan is bounded, so a long backfill or many connected mailboxes may take multiple runs.
- Optional AI categorization for Gmail requires a Gemini paid-service project, appropriate Gmail OAuth approval, and explicit end-user consent in Ledger. Set `GEMINI_API_KEY` on both deployments and `GEMINI_GMAIL_CATEGORIZATION=enabled` on both to make that opt-in visible. Email bodies, amounts, dates, and bank references never go to Gemini.
