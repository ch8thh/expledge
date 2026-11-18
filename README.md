# Ledger · Personal Expense Tracker

**Track spending, bank balance, and monthly budgets in INR.** Ledger is a mobile-first progressive web app designed for iPhone 12. Open it from the Home Screen, or log a purchase from anywhere on your unlocked iPhone using Back Tap.

[Features](#features) · [Architecture](#architecture) · [Deployment](#1-set-up-the-private-google-sheet) · [iPhone setup](#3-install-the-pwa-on-iphone-12) · [Local development](#local-development)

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
| Cloudflare Pages and Pages Functions | Free-tier hosting and a same-origin API relay for the browser. |
| Google Apps Script and a private Google Sheet | Authenticated read/write API and source of truth for transactions, rules, and settings. |
| Apple Shortcuts and Files | Back Tap logger with an independent, file-backed outbox. |

The browser sends requests through the Pages Function. Apple Shortcuts sends authenticated requests directly to Apps Script. Both write to the same private Sheet. This setup uses free tiers and the included `pages.dev` subdomain. You’ll need a personal Google account, a Cloudflare account, and an iPhone with Shortcuts installed.

## 1. Set up the private Google Sheet

1. Create a blank Google Sheet in your personal Google account. Keep its sharing set to **Restricted**.
2. Open **Extensions → Apps Script**. Replace the editor contents with [Code.gs](apps-script/Code.gs), then save.
3. Select **setup** in the function dropdown, click **Run**, and authorize the script as the sheet owner. Confirm that `Transactions`, `Rules` and `Settings` appeared. The original blank tab is optional.
4. Open **Project Settings → Script Properties**. Copy **API_KEY** for use on your iPhone. Leave **SHEET_ID** in place. Keep the key out of the repository, URL, and any shared Shortcut.
5. Select **Deploy → New deployment → Web app**. Set **Execute as** to **Me** and **Who has access** to **Anyone**. Deploy and copy the URL ending in `/exec`. If **Anyone** is unavailable in a managed account, use a personal Google account. Access to the API requires the generated key in each JSON POST. Opening the URL in a browser shows a public health message.
6. To release script changes later, select **Deploy → Manage deployments → Edit → New version → Deploy**. This keeps the existing deployment URL.

[Google Apps Script web app guide](https://developers.google.com/apps-script/guides/web) · [Content Service and redirects](https://developers.google.com/apps-script/guides/content)

## 2. Deploy on Cloudflare Pages Free

1. Push this project directory as the root of a personal GitHub or GitLab repository. Include `functions/`, `public/`, `.npmrc`, and the package lock if present. Use a private repo if preferred.
2. In Cloudflare, open **Workers & Pages → Create application → Pages → Connect to Git**. Select the repository and production branch. Set **Build command** to `npm run build` and **Build output directory** to `dist`. Leave **Root directory** blank if `package.json` is at the repo root.
3. In the project’s **Settings → Variables and Secrets**, add `APPS_SCRIPT_URL` for **Production**, with the exact `https://script.google.com/macros/s/…/exec` URL. Add it for Preview if you will use preview deployments. Deploy or redeploy after saving.
4. Open the assigned HTTPS `pages.dev` URL. In **Settings & Rules → Google Sheets connection**, enter **API_KEY**, tap **Connect**, and confirm the header displays **Sheets connected** after sync. Add a test entry and check the Sheet.

The included Pages Function sends authenticated requests to Apps Script and follows Google’s response redirect. It lets the browser use a same-origin API. The static app and Function fit Cloudflare’s free plan quotas for typical personal use. The free Pages subdomain supplies HTTPS. A dashboard-only upload of `dist` would omit the Function, so use Git deployment for these steps.

[Cloudflare Pages Git setup](https://developers.cloudflare.com/pages/get-started/git-integration/) · [Pages Function variables](https://developers.cloudflare.com/pages/functions/bindings/) · [Free plan pricing](https://developers.cloudflare.com/pages/functions/pricing/)

## 3. Install the PWA on iPhone 12

1. Visit the **production** URL in **Safari** on an iPhone running iOS 15.4 or newer.
2. Tap **Share → Add to Home Screen**. Enable **Open as Web App** if shown, then tap **Add**.
3. Open **Ledger** from the Home Screen. Enter the tracker key there if prompted and let the first sync finish online.
4. Use **Recalibrate balance** with your current balance and set monthly budgets. Synced rows stay in Sheets if iOS clears the web app’s local data. If the app starts empty after a purge, reconnect from Settings. Offline edits still waiting in the browser outbox are subject to device storage retention. The Home Screen app requires no native signing or provisioning renewal.

[Apple’s Home Screen instructions](https://support.apple.com/guide/iphone/iph42ab2f3a7/ios)

## 4. Build the Back Tap Shortcut

Use a local file under **On My iPhone** in Files. The Shortcut writes each entry there before attempting the network request. A network action can terminate a Shortcut, so writing first protects the entry even when the request fails before an `If` can run.

### Prepare the file

1. In Files, create **On My iPhone → Ledger**.
2. Create a temporary Shortcut with **Text** containing ` ` (a single space), **Set Name** to `ledger-outbox.txt`, then **Save File** to the Ledger folder. Turn **Ask Where to Save** off. Run it once.

### Add actions in this order

1. Create a Shortcut named **Log Expense**. Add **Ask for Input** with type **Text** and prompt `Amount, category, note · e.g. 150 f lunch`. Save its output as variable **Line**.
2. Optional input guard: add **Match Text** on **Line** with `^\+?\d+(?:\.\d{1,2})?(?:/[1-9]\d*)?(?:[ \t]+[^\r\n]*)?$`. If it has no value, add **Show Notification** with `Try 150 f lunch`, then **Stop This Shortcut**. Use a number greater than zero, and for splits use at least two people. Credits cannot be splits.
3. Add **Current Date → Format Date**. Choose **Custom** with `yyyy-MM-dd'T'HH:mm:ss.SSSXXXXX`. Set the result as **LoggedAt**. Add two **Random Number** actions, each between 100000000 and 999999999. In a **Text** action, insert both Random Number results separated by a hyphen and set this as **EntryID**. Insert the numbers as unformatted digits if a magic variable offers format options.
4. Add **Text** containing `[EntryID]|[LoggedAt]|[Line]` using the three magic variables. Use **Append to Text File**, choose the Ledger folder, set the file path to `ledger-outbox.txt` and enable **Make New Line**. In the editor, confirm the file contains the original line with its ID and time.
5. Add **Get File from Folder**, choose the same folder and filename, then **Get Text from Input**. Set its result to **Queue**.
6. Add **URL** with the Google Apps Script `/exec` URL. Add **Get Contents of URL** with **POST** and **Request Body → JSON**. Add three text fields:

   | Field | Value |
   | --- | --- |
   | `action` | `shortcutBatch` |
   | `key` | the private **API_KEY** |
   | `queue` | **Queue** magic variable |

7. Add **Get Dictionary from Input** using the response, then **Get Dictionary Value** for `ok`. In **If** this value is **true**, create **Text** with a single space, **Set Name** to `ledger-outbox.txt`, and **Save File** to the Ledger folder with **Ask Where to Save** off and **Overwrite If File Exists** on. Optionally add **Show Notification** with `Logged`. In **Otherwise**, use the response’s `error` field in a notification. The file stays intact when there is an error.
8. Run the Shortcut within the editor once while online. Allow access to your local file and Google’s script host if iOS prompts. Avoid overlapping runs while one request is still in progress.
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

Use Node.js 22 or later. Vite serves the interface for local development, including offline queue behavior. A production build is required to test the service worker. For live local sync, build, add `APPS_SCRIPT_URL` to a gitignored `.dev.vars`, then run `npx wrangler pages dev dist` from this directory. Startup, offline installation, and production API requests can be exercised against that server before deploying.
