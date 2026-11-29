# Ledger

Ledger is a personal expense tracker for spending in Indian rupees. Log purchases, reconcile bank statements, and see how much you can spend for the rest of the month. Install it as a web app on Android or iOS.

[Open Ledger](https://ledger-expense-tracker.pages.dev/) · [Install on mobile](#install-on-mobile) · [Run locally](#local-development) · [Deploy on Cloudflare](docs/deployment.md)

## Features

- **Transactions and budgets.** Log expenses, income, self-transfers, and split payments. Set monthly and category limits, track recurring bills, and see your safe daily allowance and month-end forecast.
- **Spending analytics.** Browse by month and see category totals, daily trends, top merchants, and six months of cash flow.
- **Bank statement import.** Import CSV or XLSX files on your device. Ledger preserves transaction dates, recognizes common Indian bank formats, and flags possible duplicates. Optional Gemini suggestions help categorize unfamiliar merchants.
- **Gmail bank alerts.** Connect Gmail to import supported transaction alerts from selected bank senders, including future alerts. Review uncertain matches before adding them to your ledger.
- **Quick entry on iPhone.** Log an expense through Back Tap or the Action Button using separate prompts for amount, category, and an optional note.
- **Account controls.** Sign in with a username and password, set your own four-digit PIN to reveal the balance, and manage custom categories, rules, and dark mode.

## Install on mobile

### Android

1. Open [Ledger](https://ledger-expense-tracker.pages.dev/) in Chrome.
2. Tap **More (⋮) → Install and create shortcut → Install**. Depending on the Chrome version, the menu may say **Install app**. Open Ledger from the launcher and log in. [Chrome’s web app installation instructions](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid)
3. Use **New transaction** on Home to log an expense.

### iPhone and iPad

1. Open [Ledger](https://ledger-expense-tracker.pages.dev/) in Safari.
2. Tap **Share → Add to Home Screen**. Enable **Open as Web App** if shown, then tap **Add**.
3. Launch Ledger from the Home Screen and log in. On a compatible iPhone, [set up Log Expense](docs/iphone-shortcuts.md) to open the three prompts with Back Tap or the Action Button.

[Apple’s Home Screen instructions](https://support.apple.com/guide/iphone/iph42ab2f3a7/ios)

### First run on either platform

- **Home** opens on transaction entry, with analytics and a spending-month picker below. In **Monthly Budget**, set spending limits and find the PIN-protected balance at the bottom.
- Use **Recurring bills** for monthly payments. In **Settings & Rules**, you can create custom categories, add categorization rules, import bank statements, connect Gmail bank alerts, or turn on Dark mode.
- Tap **Sync now** in the header to upload pending changes and fetch the latest account data. A fresh app launch needs an internet connection to check your session. While a verified session is open, offline edits queue on the device.

<a id="4-build-the-back-tap-shortcut"></a>

<a id="4-set-up-iphone-expense-shortcuts"></a>

### iPhone expense shortcuts

Follow the [Log Expense setup guide](docs/iphone-shortcuts.md) for the amount, category, and optional note prompts, including Back Tap and Action Button instructions.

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

React and Vite power the installable frontend. Cloudflare Pages Functions handle sessions and sync, and D1 stores each account’s transactions, rules, and settings. A separate scheduled Cloudflare Worker scans Gmail alerts. The web app and iPhone Shortcut each queue unsynced transactions for retry.

- [Cloudflare deployment and optional Gmail and Gemini integrations](docs/deployment.md)
- [Balance calculations, split expenses, and statement reconciliation](docs/spending-and-imports.md)
- [Product brief](PRODUCT.md) and [design system](DESIGN.md)
