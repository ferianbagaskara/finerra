# Finerra — Financial with Luck

Finerra is a private personal finance tracker for your wealth and cash-purchase self-debt. It runs right in your browser and keeps everything in a single `finance-data.json` file on your own device.

**Live app:** [https://ferianbagaskara.github.io/finerra/](https://ferianbagaskara.github.io/finerra/)

## What You Can Track

- **Overview:** Your total wealth, monthly change, top accounts, and top active self-debt items at a glance.
- **Wealth:** All your money grouped into 3 buckets — **Full Liquid** (cash and bank accounts), **Semi-Liquid** (easy-to-sell investments), and **Non-Liquid** (deposits and locked assets, with maturity reminders).
- **Self-Debt:** Track cash purchases that count down automatically every day until paid off, showing your daily and monthly burn and remaining months.
- **Insights:** Simple charts for your wealth progress, monthly growth, monthly burn trend, and active self-debt count over `6M`, `1Y`, or `ALL`.

## How to Use

### 1. Try it first
1. Open [https://ferianbagaskara.github.io/finerra/](https://ferianbagaskara.github.io/finerra/).
2. Click **Download example data to test-drive**.
3. Drag and drop `example-finance-data.json` onto the page to explore with sample numbers.

### 2. Start with your own data (Desktop Chrome, Edge, or Brave)
1. Click **Create new file** and choose where to save `finance-data.json` on your computer.
2. Every change saves straight to that file automatically (with raw baseline verification before saving and readback verification after).
3. When you refresh or return later, Finerra resumes your last tab automatically if browser permission is still granted; otherwise click **Continue with this file** to reconnect.

### 3. Use on Phone, Tablet, Safari, or Firefox
1. Create a new file or open an existing `finance-data.json` to work locally in your browser.
2. Refreshing safely reopens your valid browser working copy and last tab automatically.
3. When you want to back up or switch devices, export an updated `finance-data.json` from the file menu.

### Quick Tips
- **Hide amounts:** Press `Shift + H` on desktop (or use the eye button) to blur all numbers when someone is nearby.
- **Fast balance updates:** Press `U` on desktop to update all your account balances in one step.
- **Quick save & switching:** Click the **File Status** pill in the header to check save status (`Saved to disk`, `Local draft`, `Unsaved changes`, `Reconnect`, or `Save error`), download a backup, open **Data & CSV exports**, or **Close / Switch file** (with one-click **Resume current file**). Press `Ctrl + S` (`Cmd + S` on Mac) anytime.
- **Settings (gear button):** Switch between Light and Dark mode, toggle **English** and **Bahasa Indonesia** (with matching number and date formats), and choose your file currency (`IDR`, `USD`, `SGD`, `EUR`, `MYR`, `GBP`, `AUD`, or `JPY`). Changing the currency updates only the display symbol and keeps your numbers untouched. All figures display with 2 decimal places.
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
