# Expledge

Expledge is a personal expense tracker for spending in Indian rupees. Log purchases, reconcile bank statements, and see how much you can spend for the rest of the month. Install it as a web app on Android or iOS.

[Open Expledge](https://expledge.vercel.app/) · [Install on mobile](#install-on-mobile) · [Run locally](#local-development) · [Deployment](docs/deployment.md)

## Features

- **Transactions and budgets.** Log expenses, income, self-transfers, and split payments. Set monthly and category limits, track recurring bills, and see your safe daily allowance and month-end forecast.
- **Spending analytics.** Browse by month and see category totals, daily trends, top merchants, and six months of cash flow.
- **Bank statement import.** Import CSV or XLSX files on your device. Expledge preserves transaction dates, recognizes common Indian bank formats, and flags possible duplicates. Optional Gemini suggestions help categorize unfamiliar merchants.
- **Quick entry on iPhone.** Log an expense through Back Tap or the Action Button using separate prompts for amount, category, and an optional note.
- **Account controls.** Sign in with a username and password, set your own four-digit PIN to reveal the balance, and manage custom categories, rules, and dark mode.

## Install on mobile

### Android

1. Open [Expledge](https://expledge.vercel.app/) in Chrome.
2. Tap **More (⋮) → Install and create shortcut → Install**. Depending on the Chrome version, the menu may say **Install app**. Open Expledge from the launcher and log in. [Chrome’s web app installation instructions](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid)
3. Use **New transaction** on Home to log an expense.

### iPhone and iPad

1. Open [Expledge](https://expledge.vercel.app/) in Safari.
2. Tap **Share → Add to Home Screen**. Enable **Open as Web App** if shown, then tap **Add**.
3. Launch Expledge from the Home Screen and log in. On a compatible iPhone, [set up Log Expense](docs/iphone-shortcuts.md) to open the three prompts with Back Tap or the Action Button.

[Apple’s Home Screen instructions](https://support.apple.com/guide/iphone/iph42ab2f3a7/ios)

### First run on either platform

- **Home** opens on transaction entry, with analytics and a spending-month picker below. In **Monthly Budget**, set spending limits and find the PIN-protected balance at the bottom.
- Use **Recurring bills** for monthly payments. In **Settings & Rules**, you can create custom categories, add categorization rules, import bank statements, or turn on Dark mode.
- Tap **Sync now** in the header to upload pending changes and fetch the latest account data. A fresh app launch needs an internet connection to check your session. While a verified session is open, offline edits queue on the device.

<a id="4-build-the-back-tap-shortcut"></a>

<a id="4-set-up-iphone-expense-shortcuts"></a>

### iPhone expense shortcuts

Set up **Log Expense** on a compatible iPhone to record an amount, category, and optional note using Back Tap or the Action Button. The Shortcut is built manually in the Shortcuts app; it is not a one-tap download.

1. Sign in to Expledge and open **Settings & Rules → Back Tap Shortcut → Create pairing code**.
2. Follow the [step-by-step Shortcut setup guide](docs/iphone-shortcuts.md) to pair your account, create the Shortcut, and choose a Back Tap or Action Button trigger.
3. Run it once and check that the expense appears in Expledge. Keep the pairing file private; use **Disconnect all Shortcuts** in settings if you need to revoke access.

The pairing code expires after 10 minutes. Entries that cannot upload remain on the device for a later retry.

## Local development

Use Node.js 22.13 or later.

```sh
npm ci
npm test
npm run dev
```

To test accounts and sync against local D1:

```sh
npm run build
npx wrangler d1 migrations apply ledger-expense-tracker-v2 --local
npx wrangler pages dev dist
```

## Architecture

React and Vite power the installable frontend. Vercel serves the app and forwards account requests to a Cloudflare Worker; Cloudflare D1 stores each account’s transactions, rules, and settings. The web app and iPhone Shortcut each queue unsynced transactions for retry.

- [Deployment and optional Gemini integration](docs/deployment.md)
- [Balance calculations, split expenses, and statement reconciliation](docs/spending-and-imports.md)
- [Product brief](PRODUCT.md) and [design system](DESIGN.md)
