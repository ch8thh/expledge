# Ledger · Personal Expense Tracker

**Track spending, bank balance, and monthly budgets in INR.** Ledger is a mobile-first progressive web app designed for iPhone 12. Open it from the Home Screen, or log a purchase from anywhere on your unlocked iPhone using Back Tap.

[Features](#features) · [Architecture](#architecture) · [Deployment](#1-configure-sign-in-and-d1) · [iPhone setup](#3-install-the-pwa-on-iphone-12) · [Local development](#local-development)

## Features

| Feature | What it does |
| --- | --- |
| Balance and cashflow | Tracks debits, credits, and ignored self-transfers. Recalibrate against your actual bank balance anytime. |
| Budgets and forecasts | Shows monthly and category limits, a safe daily allowance, and a month-end forecast that accounts for one-offs and upcoming bills. |
| Split expenses | Deducts the full payment from your bank balance, counts your share toward the budget, and tracks money owed to you. |
| Statement import | Reads CSV and XLSX on your device, detects common Indian bank formats, cleans UPI narrations, and flags possible duplicates for review. |
| Back Tap logging | Records entries such as `150 f lunch` or `1200/4 f dinner` through a native Shortcuts prompt. A local outbox retries entries on the next run. |
| Spending analytics | Shows category breakdown, daily and cumulative spending, weekday versus weekend averages, top merchants, and six months of cashflow. |

## Architecture

| Component | Role |
| --- | --- |
| React, Vite, Tailwind CSS, Lucide, and Recharts | Installable frontend with a cached app shell, optimistic updates, and a browser outbox. |
| Cloudflare Pages and D1 | Same-origin sync API and database for transactions, rules, and settings. |
| Apple Shortcuts and Files | Back Tap logger with an independent, file-backed outbox. |

Users create a Ledger account with a username and password. Ledger isolates each user's transactions, rules, and settings in D1. The balance PIN controls display in the app.

## 1. Configure sign-in and D1

Apply D1 migrations before deploying:

```sh
npx wrangler d1 migrations apply ledger-expense-tracker-v2 --remote
```

For the owner of the previous personal ledger, optionally set `LEDGER_OWNER_CLAIM_CODE` as an encrypted Cloudflare Pages secret to a random 64-character lowercase hex value. The owner creates a new account, opens `/?restore=1`, and enters the code in Settings before logging transactions. The code works once and copies the previous ledger into that account. Share it privately with the owner.

## 2. Deploy on Cloudflare Pages

Use the Git-connected Pages project with build command `npm run build` and output directory `dist`. Open the app and choose **Create an account** or **Log in**. Sync starts automatically after login. Keep the account password somewhere safe. Self-service password recovery is unavailable.

## 3. Install the PWA on iPhone 12

1. Visit the **production** URL in **Safari** on an iPhone running iOS 15.4 or newer.
2. Tap **Share → Add to Home Screen**. Enable **Open as Web App** if shown, then tap **Add**.
3. Open **Ledger** from the Home Screen. Create an account or log in and let the first sync finish online.
4. Use **Monthly Budget → Total available balance** to set your balance PIN or recalibrate your balance. Set spending limits on the same tab. Synced rows stay in D1 if iOS clears the web app’s local data. Sign in again after a storage purge. Offline edits can be queued while Ledger is open with a verified session. A fresh app launch needs an internet connection to verify the session before showing locally cached account data. The Home Screen app requires no native signing or provisioning renewal.

[Apple’s Home Screen instructions](https://support.apple.com/guide/iphone/iph42ab2f3a7/ios)

## 4. Build the Back Tap Shortcut

Use a local file under **On My iPhone** in Files. The Shortcut writes each entry there before attempting the network request. A network action can terminate a Shortcut, so writing first protects the entry even when the request fails before an `If` can run.

### Prepare the file

1. In Files, create **On My iPhone → Ledger**.
2. Create a temporary Shortcut with **Text** containing ` ` (a single space), **Set Name** to `ledger-outbox.txt`, then **Save File** to the Ledger folder. Turn **Ask Where to Save** off. Run it once.

### Pair the Shortcut once

1. Sign in to Ledger and choose **Settings & Rules → Back Tap Shortcut → Create pairing code**.
2. In a temporary setup Shortcut, use **Get Contents of URL** to POST JSON to your Ledger origin followed by `/api/auth/shortcut`. Set `action` to `redeem` and `code` to the generated pairing code.
3. Read `token` from the response dictionary and save it in a private file under **On My iPhone → Ledger**. The pairing code works once and expires after ten minutes. The device token lasts one year and can be revoked in Ledger Settings.
4. In **Log Expense**, read the token from that file for the network action. Keep the file and any Shortcut that embeds its contents private. If you change Ledger accounts, finish syncing the old outbox before pairing the Shortcut with the new account.

### Add actions in this order

1. Create a Shortcut named **Log Expense**. Add **Ask for Input** with type **Text** and prompt `Amount, category, note · e.g. 150 f lunch`. Save its output as variable **Line**.
2. Optional input guard: add **Match Text** on **Line** with `^\+?\d+(?:\.\d{1,2})?(?:/[1-9]\d*)?(?:[ \t]+[^\r\n]*)?$`. If it has no value, add **Show Notification** with `Try 150 f lunch`, then **Stop This Shortcut**. Use a number greater than zero, and for splits use at least two people. Credits cannot be splits.
3. Add **Current Date → Format Date**. Choose **Custom** with `yyyy-MM-dd'T'HH:mm:ss.SSSXXXXX`. Set the result as **LoggedAt**. Add two **Random Number** actions, each between 100000000 and 999999999. In a **Text** action, insert both Random Number results separated by a hyphen and set this as **EntryID**. Insert the numbers as unformatted digits if a magic variable offers format options.
4. Add **Text** containing `[EntryID]|[LoggedAt]|[Line]` using the three magic variables. Use **Append to Text File**, choose the Ledger folder, set the file path to `ledger-outbox.txt` and enable **Make New Line**. In the editor, confirm the file contains the original line with its ID and time.
5. Add **Get File from Folder**, choose the same folder and filename, then **Get Text from Input**. Set its result to **Queue**.
6. Add **URL** with your Ledger site URL followed by `/api/ledger`. Add **Get Contents of URL** with **POST** and **Request Body → JSON**. Add three text fields:

   | Field | Value |
   | --- | --- |
   | `action` | `shortcutBatch` |
   | `token` | the token read from the private pairing file |
   | `queue` | **Queue** magic variable |

7. Add **Get Dictionary from Input** using the response, then **Get Dictionary Value** for `ok`. In **If** this value is **true**, create **Text** with a single space, **Set Name** to `ledger-outbox.txt`, and **Save File** to the Ledger folder with **Ask Where to Save** off and **Overwrite If File Exists** on. Optionally add **Show Notification** with `Logged`. In **Otherwise**, use the response’s `error` field in a notification. The file stays intact when there is an error.
8. Run the Shortcut within the editor once while online. Allow access to your local file and the Ledger site if iOS prompts. Avoid overlapping runs while one request is still in progress.
9. Open **Settings → Accessibility → Touch → Back Tap**. Choose **Double Tap** or **Triple Tap**, scroll to **Shortcuts**, and select **Log Expense**. Back Tap opens the native prompt from an unlocked screen without opening Safari.

[Apple’s JSON POST instructions](https://support.apple.com/guide/shortcuts/apd58d46713f/ios) · [Apple’s Back Tap instructions](https://support.apple.com/guide/shortcuts/apd897693606/ios)

| Input | Result |
| --- | --- |
| `150 f lunch` | ₹150 debit · Food · lunch |
| `400 p` | ₹400 debit · Petrol |
| `120 t auto` | ₹120 debit · Travel · auto |
| `1200/4 f dinner` | ₹1,200 debit · ₹300 budget spend · ₹900 pending |
| `250` | ₹250 debit · Uncategorized |
| `+5000 pocket money` or `5000 c` | ₹5,000 credit |

Other codes include `g` for Groceries, `s` for Shopping, `b` for Bills & Subscriptions and `e` for Entertainment. With no code, the rules evaluate any note.

### Verify offline replay

1. Turn on Airplane Mode and turn Wi-Fi off. Run Back Tap and enter `150 f lunch`. If iOS displays a network error, confirm the line is present in Files.
2. Restore connectivity and run Back Tap with your next entry. Both lines upload together using their original times. A lost acknowledgement is safe to retry because the server checks the stable entry IDs.
3. If a malformed input blocks the batch, copy the outbox as a backup and correct the affected line in a text editor. Preserve the ID and timestamp and keep one record per line.

## Statement AI and Gmail bank alerts

Use **Settings & Rules → Import bank statement → Review import → Review categories** to ask Gemini for suggestions or edit categories yourself. Ledger keeps existing rule matches and only sends cleaned merchant names and category labels. A missing key or failed request leaves manual import available.

Under **Settings & Rules → Gmail bank alerts**, connect Gmail, enter up to five exact bank alert sender addresses, and choose a lookback period. Scans continue on a scheduled Worker while Ledger is closed. Review uncertain matches in Settings. Matching alerts can enrich existing transactions. When importing a statement later, reconcile a matching Gmail transaction instead of creating a second record.

Gmail access is read-only. Ledger parses messages from the selected inbox senders, stores only the extracted transaction details and a hashed message identifier, and encrypts the refresh token with an account-bound encryption key. Disconnecting stops scans and clears pending alerts. Previously recorded transactions remain in Ledger and can be deleted from history. Deleting the Ledger account also clears the Gmail connection, alert queue, and processed markers. Ledger’s use of information received from Gmail adheres to the [Google Workspace User Data Policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy), including Limited Use requirements.

### Enable the integrations

- Apply the D1 migrations using the Pages configuration before deploying.
- For AI suggestions, set the Cloudflare Pages secret `GEMINI_API_KEY`. Use a project whose service terms permit processing this data. Do not use Gemini's unpaid tier for personal financial data. `GEMINI_MODEL` optionally overrides the default.
- Enable the Gmail API in a Google Cloud project. Create or update a web OAuth client with `https://ledger-expense-tracker.pages.dev/api/gmail/callback` as an authorized redirect URI. Configure its audience and the `gmail.readonly` scope. Google may require restricted-scope verification, including a security assessment where applicable, before public rollout.
- Set encrypted secrets `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, and `GMAIL_TOKEN_SECRET` on both Pages and the scheduled Worker. Use the same independently generated 64-character lowercase hexadecimal token secret in both. Changing it requires reconnecting Gmail.
- Deploy the scheduled Worker using `npx wrangler deploy --config wrangler.gmail.jsonc`. The Worker checks for due connections once a minute. Each scan is bounded, so a long backfill or many connected mailboxes may take multiple runs.
- Optional AI categorization for Gmail requires a Gemini paid-service project, appropriate Gmail OAuth approval, and explicit end-user consent in Ledger. Set `GEMINI_API_KEY` on both deployments and `GEMINI_GMAIL_CATEGORIZATION=enabled` on both to make that opt-in visible. Email bodies, amounts, dates, and bank references never go to Gemini.

## How Ledger counts money

- Balance uses full debits and credits after the last calibration. Manual calibration captures a same-day time cutoff for manual and Shortcut entries. A statement balance is treated as the closing balance on the latest dated row. Same-day statement rows are assumed included in a manually calibrated balance because common exports omit posting times. When importing a statement with multiple accounts, opt out of closing-balance calibration if the value covers only one account.
- Monthly spending and category limits use the user's share of split debits. A repayment credit closes a pending split automatically when exactly one earlier split matches the full outstanding amount and normalized payee. For different names, partial repayments, or ambiguous matches, edit the split and turn off **Pending settlement** once paid.
- The safe daily allowance includes today. An unpaid recurring template contributes to the forecast from its due date if that date is today or later. An identical merchant and amount already logged this month counts as paid. A due day beyond the month’s length uses the final day.
- Import one account statement at a time. The importer recognizes common header variants for HDFC, SBI, ICICI, Axis, Kotak, Federal and Canara. If a bank layout differs, choose the worksheet, header row and columns. Select the statement sort direction when multiple rows share the latest date. Overlapping imports match normalized date, amount, narration and direction. Check the review counts and choose how to reconcile each manual or Shortcut match.

## Local development

```sh
npm ci
npm test
npm run build
npm run dev
```

Use Node.js 22.13 or later. Run Pages and local D1 together to test accounts and sync:

```sh
npm run build
npx wrangler d1 migrations apply ledger-expense-tracker-v2 --local
npx wrangler pages dev dist
```
