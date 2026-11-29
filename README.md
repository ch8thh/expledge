# Ledger · Personal Expense Tracker

**Track spending, bank balance, and monthly budgets in INR.** Ledger is an installable web app for Android and iOS. Open Ledger from the home screen on either platform. On compatible iPhones, launch the Log Expense Shortcut with Back Tap or the Action Button.

[Features](#features) · [Architecture](#architecture) · [Deployment](#1-configure-sign-in-and-d1) · [Android and iOS setup](#3-set-up-ledger-on-android-or-ios) · [Local development](#local-development)

## Features

| Feature | What it does |
| --- | --- |
| Balance and cashflow | Tracks debits, credits, and ignored self-transfers. Recalibrate against your actual bank balance anytime. |
| Budgets and forecasts | Shows monthly and category limits, a safe daily allowance, and a month-end forecast that accounts for one-offs and upcoming bills. |
| Split expenses | Deducts the full payment from your bank balance, counts your share toward the budget, and tracks money owed to you. |
| Statement import | Reads CSV and XLSX on your device, detects common Indian bank formats, cleans UPI narrations, and flags possible duplicates for review. |
| iPhone expense Shortcut | Uses three prompts for amount, category, and an optional note. Choose an existing category or create a new one. A local outbox retries pending expenses. |
| Spending analytics | Switch months on Home to see category breakdown, daily and cumulative spending, weekday versus weekend averages, top merchants, and six months of cashflow. |
| Gmail bank alerts | Scans past and future alerts from authorized bank senders, applies category rules, and queues uncertain matches for review. |

## Architecture

| Component | Role |
| --- | --- |
| React, Vite, Tailwind CSS, Lucide, and Recharts | Installable frontend with a cached app shell, optimistic updates, and a browser outbox. |
| Cloudflare Pages and D1 | Same-origin sync API and database for transactions, rules, and settings. |
| Apple Shortcuts and Files | Log Expense Shortcut with an independent, file-backed outbox. |

Users create a Ledger account with a username and password. Ledger isolates each user's transactions, rules, and settings in D1. The balance PIN controls display in the app.

## 1. Configure sign-in and D1

Apply D1 migrations before deploying:

```sh
npx wrangler d1 migrations apply ledger-expense-tracker-v2 --remote
```

For the owner of the previous personal ledger, optionally set `LEDGER_OWNER_CLAIM_CODE` as an encrypted Cloudflare Pages secret to a random 64-character lowercase hex value. The owner creates a new account, opens `/?restore=1`, and enters the code in Settings before logging transactions. The code works once and copies the previous ledger into that account. Share it privately with the owner.

## 2. Deploy on Cloudflare Pages

Use the Git-connected Pages project with build command `npm run build` and output directory `dist`. Open the app and choose **Create an account** or **Log in**. Sync starts automatically after login. Keep the account password somewhere safe. Self-service password recovery is unavailable.

## 3. Set up Ledger on Android or iOS

### Android

1. Open [Ledger](https://ledger-expense-tracker.pages.dev/) in Chrome.
2. Tap **More (⋮) → Install and create shortcut → Install**. Depending on the Chrome version, the menu may say **Install app**. Open Ledger from the launcher and log in. [Chrome’s web app installation instructions](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid)
3. Use **New transaction** on Home to log an expense.

### iPhone and iPad

1. Open [Ledger](https://ledger-expense-tracker.pages.dev/) in Safari.
2. Tap **Share → Add to Home Screen**. Enable **Open as Web App** if shown, then tap **Add**.
3. Launch Ledger from the Home Screen and log in. On a compatible iPhone, [set up Log Expense](#4-set-up-iphone-expense-shortcuts) to open the three prompts with Back Tap or the Action Button.

[Apple’s Home Screen instructions](https://support.apple.com/guide/iphone/iph42ab2f3a7/ios)

### First run on either platform

- **Home** opens on transaction entry, with analytics and a spending-month picker below. In **Monthly Budget**, set spending limits and find the PIN-protected balance at the bottom.
- Use **Recurring bills** for monthly payments. In **Settings & Rules**, you can create custom categories, add categorization rules, import bank statements, connect Gmail bank alerts, or turn on Dark mode. Canteen and cafeteria transactions default to Food unless your saved rules say otherwise.
- Tap **Sync now** in the header to upload pending changes and fetch the latest account data. A fresh app launch needs an internet connection to check your session. While a verified session is open, offline edits queue on the device.

<a id="4-build-the-back-tap-shortcut"></a>

## 4. Set up iPhone expense shortcuts

The **Log Expense** Shortcut asks for **Amount → Category → Optional note**, in that order. Use the numeric input for amount and a single-selection list for category. The list uses full category names and includes an option to create one. Use Ledger itself for credits, self-transfers, and split expenses.

### Pair and initialize the local files

1. In Files, create **On My iPhone → Ledger**. Keep the files below private.
2. In Ledger, go to **Settings & Rules → Back Tap Shortcut → Create pairing code**. In a temporary setup Shortcut, use **Get Contents of URL** to POST JSON to `https://ledger-expense-tracker.pages.dev/api/auth/shortcut` with Text fields `action` = `redeem` and `code` = the pairing code. Redeem it within ten minutes.
3. Convert the response to a dictionary and check that `ok` is true. Save the full dictionary as JSON text in **Ledger → ledger-pairing.json** and **Ledger → ledger-categories.json**. To save each file, use **Get Text from Input**, **Set Name**, and **Save File** with **Ask Where to Save** off. The pairing file holds the device token. The categories file is refreshed after each successful upload.
4. If **ledger-outbox.txt** does not exist in the same folder, create it by saving a **Text** action containing one space. If you already have an outbox for this Ledger account, keep it. The server still understands older queued entries.

### Build Log Expense

1. Create a Shortcut named **Log Expense**. Read **ledger-pairing.json** and **ledger-categories.json** with **Get File from Folder → Get Dictionary from Input**. Set **Token** to the pairing file’s `token`. From the categories file, get `categoryPicker` and `addCategoryOption`.
2. **Amount.** Add **Ask for Input** with input type **Number** and prompt **Amount (₹)**. Save it as **Amount**. Use **Round Number** to round a copy to hundredths for validation. If Amount is less than 0.01 or differs from the rounded value, show a notification and stop the Shortcut.
3. **Category.** Add **Choose from List** using `categoryPicker`, with prompt **Category** and **Select Multiple** off. If the selected item equals `addCategoryOption`, ask for Text with prompt **New category name**. Use the entered name as **Category** and set **Create Category** to the Number `1`. For an existing category, use the selected item as **Category** and set **Create Category** to the Number `0`. New names need 1–40 characters and at least one letter or number. If the new name is invalid, stop before saving the entry.
4. **Note.** Add **Ask for Input** with type **Text** and prompt **Note (optional)**. Set the default to a single space so you can tap **Done** without typing. Save the result as **Note**. Ledger trims the default space to an empty note. Limit notes to 600 characters.
5. Add **Current Date → Format Date** using custom format `yyyy-MM-dd'T'HH:mm:ss.SSSXXXXX` as **Logged At**. Create **Entry ID** from two independent **Random Number** actions, each between 100000000 and 999999999, joined with a literal hyphen in a **Text** action.
6. Build a **Dictionary** with these exact keys and value types:

   | Key | Type | Value |
   | --- | --- | --- |
   | `id` | Text | Entry ID |
   | `timestamp` | Text | Logged At |
   | `amount` | Number | Amount |
   | `category` | Text | Category |
   | `createCategory` | Number | Create Category |
   | `note` | Text | Note |

7. Use **Get Text from Input** on the Dictionary, then **Base64 Encode** with line breaks set to **None**. Create a **Text** action with literal `v2:` immediately followed by the encoded result. Use **Append to Text File** to append that line to **Ledger → ledger-outbox.txt**, with **Make New Line** on. Save the entry before any network request.
8. Read **ledger-outbox.txt** as **Queue**. POST JSON to `https://ledger-expense-tracker.pages.dev/api/ledger` with Text fields `action` = `shortcutBatch`, `token` = **Token**, and `queue` = **Queue**.
9. If the response dictionary’s `ok` is true, replace the outbox with a single space and overwrite **ledger-categories.json** with the response dictionary as JSON text. Keep **ledger-pairing.json** for the token. If the upload fails, keep the outbox so the next run can retry. Avoid overlapping Shortcut runs.
10. Run **Log Expense** once in the Shortcuts editor. Allow access to the local Ledger folder and the Ledger site if iOS asks. Then assign the Shortcut to either trigger below.

To refresh the picker after adding categories in Ledger without logging an expense, POST `action` = `shortcutCategories` and `token` = **Token** to `/api/ledger`, then save the successful response to **ledger-categories.json**. Offline runs use the last saved picker. If you switch Ledger accounts, sync the old outbox before pairing with the new account.

[Apple’s list picker instructions](https://support.apple.com/guide/shortcuts/apd4dcacc115/ios) · [Apple’s JSON POST instructions](https://support.apple.com/guide/shortcuts/apd58d46713f/ios)

### Launch it with Back Tap

Open **Settings → Accessibility → Touch → Back Tap**. Select **Double Tap** or **Triple Tap**, then choose **Log Expense** under **Shortcuts**. Use the gesture while your iPhone is unlocked to bring up the expense prompts. [Apple’s Back Tap guide](https://support.apple.com/guide/shortcuts/apd897693606/ios)

### Launch it with the Action Button

1. On an iPhone with an Action Button, open **Settings → Action Button**.
2. Swipe to **Shortcut**, tap **Choose a Shortcut**, and select **Log Expense**.
3. While your iPhone is unlocked, press and hold the Action Button. The Shortcut opens the numeric amount prompt, then the category picker, then the optional note prompt. Confirm the expense in Ledger after the first run. You can assign the same Shortcut to both Back Tap and the Action Button.

[Apple’s Action Button Shortcut guide](https://support.apple.com/guide/shortcuts/run-shortcuts-with-the-action-button-apdfea15680b/ios)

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
