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

Users sign in with Google. Ledger uses the Google account identifier to isolate each user's transactions, rules, and settings in D1. The balance PIN controls display in the app.

## 1. Configure sign-in and D1

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), create a **Web application** OAuth client. Configure the app's audience and add `https://ledger-expense-tracker.pages.dev/api/auth/callback` as an authorized redirect URI. For a different deployment, use its HTTPS origin and update `LEDGER_ORIGIN` in `wrangler.jsonc`. An external app in Testing can only sign in users on its test-user list.
2. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as encrypted Cloudflare Pages Production secrets. Keep the downloaded Google client configuration out of Git.
3. For initial migration of the old personal ledger, flush the browser and Shortcut outboxes while the old deployment is still active. Set `LEDGER_LEGACY_OWNER_EMAIL` to the owner's verified Google email before switching deployments. On that owner's first sign-in, Ledger copies the old rows, settings, and rules to the account once. The legacy tables are retained as a backup. Other accounts start empty. Skip this secret for a fresh deployment.
4. Apply the D1 schema before deploying the application:

```sh
npx wrangler d1 migrations apply ledger-expense-tracker-v2 --remote
```

## 2. Deploy on Cloudflare Pages

Use the Git-connected Pages project with build command `npm run build` and output directory `dist`. Open the app and choose **Continue with Google**. The app starts syncing automatically after sign-in. The tracker key from the personal deployment is retired.

## 3. Install the PWA on iPhone 12

1. Visit the **production** URL in **Safari** on an iPhone running iOS 15.4 or newer.
2. Tap **Share → Add to Home Screen**. Enable **Open as Web App** if shown, then tap **Add**.
3. Open **Ledger** from the Home Screen. Sign in with Google and let the first sync finish online.
4. Use **Recalibrate balance** with your current balance and set monthly budgets. Synced rows stay in D1 if iOS clears the web app’s local data. Sign in again after a storage purge. Offline edits can be queued while Ledger is open with a verified session. A fresh app launch needs an internet connection to verify the session before showing locally cached account data. The Home Screen app requires no native signing or provisioning renewal.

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

Use Node.js 22.13 or later. Run Pages and local D1 together to exercise authentication and sync. For a complete sign-in test, add a localhost callback to a separate Google OAuth client and set the matching `LEDGER_ORIGIN`, `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET` in a gitignored `.dev.vars`.

```sh
npm run build
npx wrangler d1 migrations apply ledger-expense-tracker-v2 --local
npx wrangler pages dev dist
```
