# Finerra — Financial with Luck

Finerra is a private personal finance tracker for your wealth and cash-purchase self-debt. It runs right in your browser and keeps everything in a single `finance-data.json` file on your own device.

**Live app:** [https://ferianbagaskara.github.io/finerra/](https://ferianbagaskara.github.io/finerra/)

## What You Can Track

- **Overview:** Your total wealth, monthly change, top accounts, and top active self-debt items at a glance.
- **Wealth:** All your money grouped into 3 buckets — **Full Liquid** (cash and bank accounts), **Semi-Liquid** (easy-to-sell investments), and **Non-Liquid** (deposits and locked assets, with maturity reminders).
- **Self-Debt:** Spread a cash purchase over the useful-life period you choose. The remaining cost counts down daily; this is not borrowing, a bill, or a payment schedule, and it does not reduce Total wealth. Monthly burn is a 30-day estimate.
- **Insights:** Simple charts for your wealth progress, monthly growth, monthly burn trend, and active self-debt count over `6M`, `1Y`, or `ALL`.

## How to Use

### 1. Try it first
1. Open [https://ferianbagaskara.github.io/finerra/](https://ferianbagaskara.github.io/finerra/).
2. Click **Try demo** on the welcome or Close / Switch screen. Explore all four pages with clearly labelled, read-only sample data. Your existing file and browser copy are not opened or changed by the preview.
3. If your changes are only in temporary memory, save or download a backup first; demo entry stays blocked until they are safe. Click **Exit demo** to return. Refreshing the demo stays in the preview for that tab. Editing, importing, saving, and backups are intentionally unavailable in the demo.

For a fully editable trial, **Download example data to test-drive** remains available. Open the downloaded `example-finance-data.json` as a separate file using the normal safe switching flow. If the browser blocks the demo's session marker, use this download instead.

### 2. Start with your own data (Desktop Chrome, Edge, or Brave)
1. Click **Create new file** and choose where to save `finance-data.json` on your computer.
2. Every change saves straight to that file automatically (with raw baseline verification before saving and readback verification after).
3. When you refresh or return later, Finerra resumes your last tab automatically if browser permission is still granted; otherwise click **Continue with this file** to reconnect.

### 3. Use on Phone, Tablet, Safari, or Firefox
1. Create a new file or open an existing `finance-data.json` to work locally in your browser.
2. Refreshing safely reopens your valid browser working copy and last tab automatically.
3. When you want to back up or switch devices, export an updated `finance-data.json` from the file menu.

### Quick Tips
- **Read the Overview correctly:** Total wealth uses your latest recorded balances, not live bank balances. The latest record date and this-month coverage show how current the data is. Monthly growth means balance change since the preceding month-end, not income or investment returns; missing history stays unavailable.
- **Account details:** Start with name, liquidity tier, and initial balance. Each tier has an example. Category and applicable maturity date sit under **Optional details**; populated details open automatically. Detailed past balances are under **Balance history**.
- **Keep a separate backup:** “Saved in browser” is not a downloaded file. Browser data can be cleared. If you see “Not saved in browser”, keep the tab open and download a backup before leaving.
- **Hide amounts:** Press `Shift + H` on desktop (or use the eye button) to blur all numbers when someone is nearby.
- **Fast balance updates:** Press `U` to select accounts and update their balances together. Last-recorded dates and monthly review suggestions help you choose. Only selected accounts with changed balances or notes are saved; unchanged values do not create new records. Changing the date reloads that date’s values after confirmation if you have edits.
- **Quick save & switching:** Click the **File Status** pill in the header to check save status (`Saved to disk`, `Saved in browser`, `Not saved in browser`, `Reconnect`, or `Save error`), download a backup, open **Data & CSV exports**, or **Close / Switch file** (with one-click **Resume current file**). Press `Ctrl + S` (`Cmd + S` on Mac) anytime.
- **Settings (gear button):** Switch between Light and Dark mode, toggle **English** and **Bahasa Indonesia** (with matching number and date formats), and choose your file currency (`IDR`, `USD`, `SGD`, `EUR`, `MYR`, `GBP`, `AUD`, or `JPY`). Changing the currency changes the label stored in this file, not the values. It does not convert exchange rates: 100 stays 100. All figures display with 2 decimal places.
- **Sync across devices:** Save your `finance-data.json` inside your own synced folder, such as Google Drive, OneDrive, iCloud, or Syncthing.

## Privacy & Your Data

Finerra has no server, no login, and no tracking. It works offline with strict browser security (`connect-src 'none'`, `font-src 'self'`, `script-src 'self'`) and never sends your file over the internet.

When replacing a file with unsaved changes, Finerra validates the incoming file first (rejecting malformed JSON, duplicate keys, duplicate IDs, or broken account references), shows a preview confirmation dialog, lets you download a backup first, and keeps a previous copy in browser recovery storage. Creating a new file refuses nonempty targets so existing files are never accidentally overwritten. Legacy FINANS browser copies can be imported non-destructively without touching the original database.

Your numbers stay inside your own `finance-data.json` file, which you can back up, move, or open anytime. You can also export your accounts and self-debt records to CSV files whenever you want.

## Run Locally

If you want to run Finerra on your own computer:

```bash
npm install
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
npm run verify:browser
```

© 2026 Ferian Bagaskara. All rights reserved.
