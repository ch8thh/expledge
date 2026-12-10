# Deploy Expledge

## Configure D1

Create a D1 database and set its name and ID in `wrangler.jsonc`. Keep the binding named `LEDGER_DB`. Set the Pages project name and substitute your database name in the migration command.

```sh
npx wrangler d1 migrations apply YOUR_D1_DATABASE --remote
```

For an existing deployment with pre-account Expledge records, optionally set `LEDGER_OWNER_CLAIM_CODE` as an encrypted Cloudflare Pages secret to a random 64-character lowercase hex value. The owner creates a new account, opens `/?restore=1`, and enters the code in Settings before logging transactions. The code works once and copies the previous data into that account. Share it privately with the owner.

## Deploy on Cloudflare Pages

Connect the repository to a Cloudflare Pages project. Set the build command to `npm run build` and the output directory to `dist`. Open the app and choose **Create an account** or **Log in**. Sync starts automatically after login. Keep the account password somewhere safe. Self-service password recovery is unavailable.

## Statement AI

Use **Settings & Rules → Import bank statement → Review import → Review categories** to ask Gemini for suggestions or edit categories yourself. Expledge keeps existing rule matches and only sends cleaned merchant names and category labels. A missing key or failed request leaves manual import available.

Set the Cloudflare Pages secret `GEMINI_API_KEY` to enable suggestions. Use a project whose service terms permit processing this data. Do not use Gemini's unpaid tier for personal financial data. `GEMINI_MODEL` optionally overrides the default.

## Retire an existing Gmail integration

After deploying the updated Pages app, remove the old `ledger-gmail-sync` Worker and its schedule, remove the Gmail-specific secrets from Pages, and revoke the old Google OAuth client if it was dedicated to Expledge. Then apply migration `0005_remove_bank_alerts.sql` using the D1 migrations command above. It deletes stored connection tokens and unprocessed alerts. Previously saved transactions remain available.

## Vercel website with Cloudflare D1

The Vercel deployment uses Vercel Functions as a guarded gateway to the separate Cloudflare Worker in `workers/api.js`. The Worker uses a D1 binding and reuses the existing account API. User accounts remain separated by account ID in the shared database. The original Pages app can continue operating independently.

1. For a preview, create a separate D1 database, update a copy of `wrangler.api.jsonc` with its name and ID, and apply the migrations. Do not point an experimental preview at production data.
2. Create a 64-character lowercase hexadecimal gateway secret with `openssl rand -hex 32`. Keep it private and never commit it. Set it on the Worker as `EXPLEDGE_GATEWAY_SECRET` using `wrangler secret put --config <worker-config>`.
3. Deploy the Worker with `EXPLEDGE_PUBLIC_ORIGIN` set to the exact HTTPS origin of the corresponding Vercel deployment (no trailing slash). This setting must use a stable domain, not a deployment-specific preview URL.
4. Configure the same origin and gateway secret in Vercel as `EXPLEDGE_PUBLIC_ORIGIN` and `EXPLEDGE_GATEWAY_SECRET`, and set `EXPLEDGE_API_ORIGIN` to the Worker's HTTPS origin. Store the gateway secret as a Vercel secret; never expose it through a `VITE_` variable. Use separate secrets, Worker, and database for preview and production.
5. Build with `npm run build` and publish `dist`. The Vercel Functions under `api/` forward only the required headers to the Worker. Configure a production domain before deploying production and use the exact domain for both origin settings. Changing domains requires updating both.
6. Verify signup, login, account isolation, sync, imports, Shortcuts and deletion on the isolated preview. Reinstall the app and update iPhone Shortcut URLs for the new origin. Browser storage and sessions do not automatically transfer between domains.

Vercel Functions have request and response size limits. Expledge parses statement files on-device, but large imports and very large account sync responses may exceed Vercel's limits. See the [Vercel function limits](https://vercel.com/docs/functions/limitations) before relying on large histories.
