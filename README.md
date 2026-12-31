# Finerra — Financial with Luck

Finerra is a local-first personal finance tracker for wealth, liquidity, purchase planning and cash-purchase self-debt. Your records live in a portable `finance-data.json` file you control, without an account or backend.

**Live app:** [ferianbagaskara.github.io/finerra](https://ferianbagaskara.github.io/finerra/)

## What it does

| View | What you can track |
| --- | --- |
| **Overview** | Total recorded wealth, monthly balance change, top accounts and active purchases. |
| **Wealth** | Accounts and history across Full Liquid (cash/banks), Semi-Liquid (flexible investments), and Non-Liquid (locked assets, with maturity reminders). |
| **Self-Debt** | Spread the cost of a cash purchase over its useful life. The remaining cost counts down daily; it is not a loan, repayment schedule or deduction from wealth. |
| **Self-Plan** | Plan purchases you have not bought yet, estimate total spending and 30-day useful-life cost. When bought, review the actual details and move it into Self-Debt. Plans never change actual wealth or Self-Debt. |
| **Insights** | Wealth progression, monthly growth, purchase burn and active item trends over 6 months, 1 year or all history. |

## Getting started

1. Open the [live app](https://ferianbagaskara.github.io/finerra/). Choose **Try demo** for an isolated, read-only tour through all five pages. It does not change your data.
2. To edit your own data, use a desktop browser with native file-picker and write support (such as a compatible Chrome or Edge installation). Click **Open existing file** for your latest JSON, or select your currency and click **Create new file**. Choose the actual local file.
3. Changes you explicitly save write directly to that file. After refresh or Close / Switch, choose **Open existing file** explicitly. There is no automatic file reopen, Continue or recent-file action.
4. If the required APIs are unavailable, Create/Open are disabled. The demo and recovery downloads still work. Use a supported browser to edit; there is no editable browser-copy fallback.

The normal welcome has only **Open existing file**, **Create new file** and **Try demo**. An actual unsaved or legacy copy opens a separate safety handoff so you can export it without losing data; it is not a normal fourth action. Downloads never clear the recovery guard.

Finerra is a regular web app, not an installable/offline PWA. An already-loaded page can keep working while open, but reopening offline is not guaranteed. The same build supports a project subpath or domain root; current hosting is unchanged. See [portable deployment and PWA retirement](docs/PORTABLE_DEPLOYMENT.md).

## Data ownership & safety

- **You own the file.** Finerra has no backend, login, remote fonts or analytics. It uses a strict browser security policy and does not transmit your file.
- **Verify the save.** “Saved to file” means the actual disk content was checked after the write. Invalid or changed files, lost permission and failed writes stop editing rather than silently overwrite data.
- **File compatibility.** Existing format-v1 files open without migration. Saving the first Self-Plan item creates format v2; older Finerra builds cannot open v2 files, even after plans are removed. Keep a separate v1 backup if needed and use the current app on every device. JSON backups include plans; existing CSV exports cover only actual balances and purchases.
- **Keep a separate backup.** The file menu offers JSON backup and CSV exports. A rejected save may be preserved as **Recovery copy**; download it or save to a new, empty file. Downloading recovery is not saving the linked file, and older recovery copies remain separate.
- **No automatic sync.** Edit from one device at a time. Confirm the file was saved, close/switch, then wait for external sync to finish or transfer the newest JSON manually. An older download is not the latest version. Concurrent/offline cloud-folder changes are not coordinated by Finerra.
- **Browser-held document copies are recovery-only.** Existing legacy FINANS/browser copies may be exported without modifying the original. Browser-origin storage is shared among same-origin Pages paths; namespaces are not isolation. See [file safety](docs/FILE_SAFETY.md) for conflict, backup and migration details.

## Key features

- **Plan before buying:** Find Self-Plan in More. Record estimated price, useful life, optional target date and details. Mark as purchased only after buying; review actual price/date/life and confirm to move the plan to Self-Debt in one verified save. No automatic account debit. Estimates use exact calendar days and are not bills or a savings schedule.

- **Fast balance updates:** Select the labelled Update balances action (or press `U`) and review the changed count before saving. If there are no accounts yet, add the first account instead. Wealth offers direct Add account and View accounts actions. Unchanged/format-only balances do not create history. Exact-date notes can be corrected separately; a new dated note requires an actual balance change.
- **Precise history and purchases:** Amounts entered in English or Bahasa Indonesia must be valid in that locale. Negative, malformed or unrepresentable values are rejected; existing imported precision is not rounded merely because you open or edit other fields. Initial/resale amounts may be genuinely blank, while explicit zero is deliberate. Moving a snapshot to an occupied date is refused.
- **Charts without hover:** Overview and Insights show the latest plotted value and an expandable **View chart values** table with every plotted month. Keyboard and touch users can read the same displayed values; privacy mode removes the summaries and tables as well as the charts.
- **Useful finance context:** Overview uses recorded balances, not live bank values. Self-Debt monthly burn is a 30-day estimate; paid-off and early-closed purchases retain their domain-specific history.
- **Privacy and ergonomic controls:** Light/dark mode, `Shift + H` or eye button to hide amounts, `1`–`5` navigation (4 Insights, 5 Self-Plan), and the file-status menu for save state/backup/Close & Switch. Settings → Keyboard shortcuts shows the shortcuts and lets you turn off single-key commands. `Ctrl/Cmd + S` is available when editing a linked file.
- **Currency and language:** EN/ID; IDR, USD, SGD, EUR, MYR, GBP, AUD and JPY. Changing currency relabels amounts, not exchange rates (100 stays 100). Displayed summaries use two decimals; editors preserve exact imported values.

## Development & verification

Use Node.js 22.24.0 and npm 10.9.9 (see `.nvmrc` and the [CI contract](docs/CI.md)).

```sh
npm ci
npm run dev
npm run verify:ci
```

`verify:ci` runs the exact Erra token pin, release metadata, typecheck, lint, unit tests, production build, browser regressions and required [accessibility checks](docs/ACCESSIBILITY.md). For local engine checks run `npm run verify:compat` after installing the matching Chromium/Firefox/WebKit runtimes as described in [reliability](docs/RELIABILITY.md). `npm run benchmark:local` provides optional diagnostics, not timing gates.

Repository structure: `src/` application code and co-located tests; `public/` URL-stable assets; `scripts/checks/` static checks, `scripts/browser/` production verification and harnesses, `scripts/bench/` diagnostics; `docs/` product/design/engineering documentation. CI deploys to Pages only after verification of the current main push.

## Documentation & license

- [Product requirements](docs/PRD.md) · [Design system](docs/DESIGN.md)
- [File safety](docs/FILE_SAFETY.md) · [Reliability and device checks](docs/RELIABILITY.md) · [Accessibility](docs/ACCESSIBILITY.md)
- [CI](docs/CI.md) · [Release policy](docs/RELEASE.md) · [Changelog](CHANGELOG.md)
- [Agent instructions](AGENTS.md)

© 2026 Ferian Bagaskara. All rights reserved. Finerra is currently unlicensed (`UNLICENSED` in `package.json`).
