# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Ledger is for individuals who track personal spending and bank balances in Indian rupees. Ledger is a mobile-first progressive web app for Android and iOS. Android and iOS users can install Ledger from their browser. On compatible iPhones, Back Tap or the Action Button can launch the Log Expense Shortcut.

## Product Purpose

Ledger helps users record purchases as they happen, reconcile them against bank statements, and see how much they can spend for the rest of the month. It brings together bank balance, monthly and category budgets, upcoming bills, and money owed from split expenses.

## Positioning

Ledger combines quick mobile expense entry with on-device import of Indian bank statements. Users can capture a purchase on either platform and reconcile it later against the bank’s record.

## Operating Context

- Users can log entries in the web app or through an Apple Shortcut. Both paths queue unsynced entries. The Shortcut uses a file-backed outbox and preserves entry IDs and timestamps on retry.
- Cloudflare D1 stores transactions, rules, and settings. Users create a Ledger account with a username and password, then sync data to their own account. The Log Expense Shortcut uses a one-time pairing code to obtain an account-scoped logging credential.
- Users can recalibrate against their actual bank balance and review suggested matches when importing CSV or XLSX statements. Imports support common Indian bank formats and allow manual column mapping.

## Capabilities and Constraints

- For a split expense, the full payment reduces the bank balance, the user’s share counts against the budget, and the remainder is tracked as owed.
- Monthly planning includes category limits, a safe daily allowance, and a month-end forecast that accounts for one-off expenses and upcoming bills.
- Spending analysis includes category totals, daily and cumulative spending, weekday and weekend averages, top merchants, and six months of cash flow.
- Bank statement files are parsed on the device. Possible duplicates and matches to manual or Shortcut entries can be reviewed before reconciliation.

## Evidence on Hand

- [Original README](../ledger-original/README.md) documents installation, Shortcut input examples, statement reconciliation, and calculation rules.
- [Original finance code](../ledger-original/src/finance.js), [statement importer](../ledger-original/src/importer.js), and [tests](../ledger-original/test) provide implementation references.

## Product Principles

- Make purchases quick to capture and keep queued entries available for retry.
- Keep bank balance, budget spending, and outstanding repayments distinct.
- Give users a chance to review ambiguous statement matches and recalibrate against their actual balance.
- Make near-term spending decisions possible by showing remaining allowance and upcoming commitments.
