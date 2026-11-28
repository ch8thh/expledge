---
name: Ledger
description: Budget Dispatch for personal spending in INR
colors:
  dispatch-blue: "#243ea5"
  allowance-lime: "#e0f48f"
  ink: "#17243f"
  muted-ink: "#51617a"
  paper: "#f0f3f8"
  surface: "#ffffff"
  rule: "#d7dfea"
  soft-blue: "#e8edfa"
  positive: "#18654c"
  warning: "#985908"
  negative: "#a72b47"
typography:
  display:
    fontFamily: "Barlow, system-ui, sans-serif"
    fontSize: "clamp(36px, 6vw, 80px)"
    fontWeight: 700
    lineHeight: 0.99
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "Barlow, system-ui, sans-serif"
    fontSize: "clamp(32px, 5vw, 54px)"
    fontWeight: 720
    lineHeight: 1
    letterSpacing: "-0.035em"
  body:
    fontFamily: "system-ui, sans-serif"
    fontSize: "14px"
rounded:
  panel: "14px"
  dispatch: "16px"
  button: "11px"
  field: "9px"
  chip: "7px"
spacing:
  phone-gutter: "16px"
  column-gap: "24px"
components:
  button-primary:
    backgroundColor: "{colors.dispatch-blue}"
    textColor: "{colors.surface}"
    rounded: "{rounded.button}"
    height: "44px"
    padding: "8px 12px"
  button-subtle:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    height: "44px"
    padding: "8px 12px"
  button-allowance:
    backgroundColor: "{colors.allowance-lime}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    height: "44px"
    padding: "8px 12px"
  text-field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    height: "44px"
    padding: "8px 9px"
  nav-current:
    backgroundColor: "{colors.soft-blue}"
    textColor: "{colors.dispatch-blue}"
  forecast-chip:
    backgroundColor: "#edf1f9"
    rounded: "{rounded.chip}"
    padding: "5px 9px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "16px"
  allowance-panel:
    backgroundColor: "{colors.dispatch-blue}"
    textColor: "{colors.surface}"
    rounded: "{rounded.dispatch}"
    padding: "clamp(21px, 4vw, 38px)"
  allowance-value:
    textColor: "{colors.allowance-lime}"
    typography: "{typography.display}"
---

# Design System for Ledger

## Overview

**Budget Dispatch** opens with what the user can safely spend today. The monthly budget scale shows how much of the limit is used. The cashflow summary and recent activity are visible on the overview, with a quick add action in the page header. Settings masks the available balance until the user enters a PIN.

## Colors

Use dispatch blue for primary actions and the allowance surface. Use lime within the blue panel to distinguish the allowance and its setup action. Use written labels and signs alongside positive, warning, and negative colors in financial data.

## Typography

Set the allowance and page titles in self-hosted Barlow Bold. Use system text elsewhere, with tabular numerals for amounts and percentages.

## Layout

At 900px and above, place navigation in a rail and recent activity beside the allowance and cashflow summary. Below 900px, use bottom navigation and place activity directly below the cashflow summary. Below 600px, shorten the transaction action to “Add” and retain its full accessible label.

## Elevation & Depth

Use color and single rules to distinguish surfaces. The cashflow summary shares the page background and uses rules to separate its columns. Dialogs use a translucent ink backdrop.

## Components

Keep transaction rows divided by single rules. Use white panels for balance controls, reports, and form groups. Keep the add-transaction action in the page header at all widths.
