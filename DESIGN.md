---
name: Expledge
description: Personal expense tracking in rupees
colors:
  stone: "#dfe1d8"
  paper: "#eef0e9"
  ink: "#373737"
  muted: "#555a53"
  rule: "#c1c5ba"
  plum: "#373737"
  deep-plum: "#373737"
  apricot: "#d9524e"
  accent: "#a63733"
  positive: "#355e4b"
  warning: "#745021"
  negative: "#a63733"
  dark-stone: "#373737"
  dark-paper: "#424442"
  dark-ink: "#dfe1d8"
  dark-accent: "#f18a84"
typography:
  display:
    fontFamily: "Instrument Serif, Georgia, serif"
    fontSize: "clamp(54px, 6.9vw, 96px)"
    fontWeight: 400
    lineHeight: 0.93
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Instrument Serif, Georgia, serif"
    fontSize: "clamp(36px, 5vw, 58px)"
    fontWeight: 400
    lineHeight: 1
  body:
    fontFamily: "Chivo, sans-serif"
    fontSize: "14px"
rounded:
  field: "7px"
  button: "7px"
  panel: "12px"
  feature-panel: "16px"
spacing:
  phone-gutter: "16px"
  workspace-gap: "24px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "#171717"
    rounded: "{rounded.button}"
    height: "44px"
  button-on-plum:
    backgroundColor: "{colors.apricot}"
    textColor: "{colors.deep-plum}"
    rounded: "{rounded.button}"
    height: "44px"
  section:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "clamp(15px, 2.2vw, 24px)"
---

# Expledge design system

Off-white is the light workspace canvas and dark grey anchors the navigation, transaction entry, and daily allowance. Coral marks primary actions and active details. Light and dark appearances have their own chart colors and financial state colors. Pair state colors with a label or amount sign.

Use Instrument Serif for welcome and page titles and Chivo for labels, controls, and tabular figures. Both fonts are self-hosted and included in the offline shell.

On phones, the welcome screen places a full-width Get started link between a short introduction and a compact weekly spending preview. The feature list follows as three rows. Short phone viewports place the category amounts beside the weekly chart so the introduction, preview, and features fit together without locking page scroll. Wider screens place the preview beside the introduction. The spending bars animate once and remain static under reduced motion. The separate account screen places the form on a paper surface against a dark grey and coral backdrop. The color field drifts into place when the account screen opens and is static under reduced motion.

At 900px and above, the workspace uses a dark grey rail, a two-column analytics grid, and a split monthly budget layout. On smaller screens, navigation uses concise labels and sits above the bottom safe area. Content stacks, and dialogs open as bottom sheets on phones. The home page starts with transaction entry. Use single rules between activity rows and reserve a soft shadow for the sample statement.

The app mark is a dark grey statement page with a folded corner and an E cut into it, on a coral field. Use it across the header, favicon, and install icons.
