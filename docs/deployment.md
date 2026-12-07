# Deploy Ledger

## Configure D1

Create a D1 database and set its name and ID in `wrangler.jsonc`. Keep the binding named `LEDGER_DB`. Set the Pages project name and substitute your database name in the migration command.

```sh
npx wrangler d1 migrations apply YOUR_D1_DATABASE --remote
```

For an existing deployment with pre-account Ledger records, optionally set `LEDGER_OWNER_CLAIM_CODE` as an encrypted Cloudflare Pages secret to a random 64-character lowercase hex value. The owner creates a new account, opens `/?restore=1`, and enters the code in Settings before logging transactions. The code works once and copies the previous ledger into that account. Share it privately with the owner.

## Deploy on Cloudflare Pages

Connect the repository to a Cloudflare Pages project. Set the build command to `npm run build` and the output directory to `dist`. Open the app and choose **Create an account** or **Log in**. Sync starts automatically after login. Keep the account password somewhere safe. Self-service password recovery is unavailable.

## Statement AI

Use **Settings & Rules → Import bank statement → Review import → Review categories** to ask Gemini for suggestions or edit categories yourself. Ledger keeps existing rule matches and only sends cleaned merchant names and category labels. A missing key or failed request leaves manual import available.

Set the Cloudflare Pages secret `GEMINI_API_KEY` to enable suggestions. Use a project whose service terms permit processing this data. Do not use Gemini's unpaid tier for personal financial data. `GEMINI_MODEL` optionally overrides the default.

## Retire an existing Gmail integration

After deploying the updated Pages app, remove the old `ledger-gmail-sync` Worker and its schedule, remove the Gmail-specific secrets from Pages, and revoke the old Google OAuth client if it was dedicated to Ledger. Then apply migration `0005_remove_bank_alerts.sql` using the D1 migrations command above. It deletes stored connection tokens and unprocessed alerts. Transactions already saved to a ledger remain available.
