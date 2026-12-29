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
2. Click **Try demo** on the welcome or Close / Switch screen. Explore all four pages with clearly labelled, read-only sample data. Your existing file and emergency recovery copies are not opened or changed by the preview.
3. If your changes are only in temporary memory, save them to a new file first; demo entry stays blocked while changes remain only in memory. A recovery download does not claim that the original file was saved. Click **Exit demo** to return. Refreshing the demo stays in the preview for that tab. Editing, importing, saving, and backups are intentionally unavailable in the demo.

For a fully editable trial, **Download example data to test-drive** remains available. Open the downloaded `example-finance-data.json` as a separate file using the normal safe switching flow. If the browser blocks the demo's session marker, use this download instead.

### 2. Start with your own data (Desktop Chrome, Edge, or Brave)
1. Choose the currency for your new file, click **Create new file**, and choose where to save `finance-data.json` on your computer.
2. Every change saves straight to that file automatically (with raw baseline verification before saving and readback verification after).
3. When you refresh or return later, Finerra resumes your last tab automatically if browser permission is still granted; otherwise click **Continue with this file** to reconnect.

### 3. Browsers without direct file editing
Phone/tablet browsers, Safari and Firefox may not support the required file picker and direct-write APIs. When those APIs are unavailable, Finerra disables **Create new file** and **Open existing file**. Use a supported desktop browser to edit. **Try demo** and recovery downloads remain available; there is no editable browser-only mode.

### 4. Recover an older browser copy
An existing browser draft appears as **Recovery copy**, even if an older version called it saved. It does not update your local file. Choose **Save recovery to new file** in a supported browser, or **Download recovery JSON**, transfer that JSON, and open it as a local file. Save As refuses a nonempty target. Downloading never marks the original file saved or deletes recovery. **Older recovery copies** retains earlier raw originals and previous recovery records.

### Quick Tips
- **Read the Overview correctly:** Total wealth uses your latest recorded balances, not live bank balances. The latest record date and this-month coverage show how current the data is. Monthly growth means balance change since the preceding month-end, not income or investment returns; missing history stays unavailable.
- **Account details:** Start with name, liquidity tier, and initial balance. Each tier has an example. Category and applicable maturity date sit under **Optional details**; populated details open automatically. Detailed past balances are under **Balance history**.
- **Keep a separate backup:** “Saved to file” means the exact disk bytes were verified. If a file write fails or permission is lost, editing pauses. Keep the tab open, reconnect if offered, or save/download the recovery. Browser recovery is emergency-only, not another editing location.
- **Hide amounts:** Press `Shift + H` on desktop (or use the eye button) to blur all numbers when someone is nearby.
- **Fast balance updates:** Press `U` to edit balances directly in a centered dialog; no account-selection step. Review the changed count and projected total, then Save. Only amounts that actually change create or update a balance record; unchanged or formatting-only values leave history untouched. Existing dated notes can be corrected separately without a new balance record. To add a new dated note, change that balance. Blank or invalid amounts block the batch; type `0` explicitly to set a zero balance. Changing the date reloads that date’s values after confirmation if you have edits.
- **Balance history:** In an account’s history, an unchanged or formatting-only Save does not rewrite the record. Date-only changes keep the exact balance and note. A move to a date with an existing observation is blocked instead of deleting that observation. Invalid amounts cannot silently become numbers.
- **Quick save & switching:** Click the **File Status** pill in the header to check save status (`Saved to file`, `Saving…`, or a recovery/reconnect notice), download a backup, open **Data & CSV exports**, or **Close / Switch file** (without disconnecting or deleting your file). Press `Ctrl + S` (`Cmd + S` on Mac) anytime.
- **Settings (gear button):** Switch between Light and Dark mode, toggle **English** and **Bahasa Indonesia** (with matching number and date formats), and choose your file currency (`IDR`, `USD`, `SGD`, `EUR`, `MYR`, `GBP`, `AUD`, or `JPY`). Changing the currency changes the label stored in this file, not the values. It does not convert exchange rates: 100 stays 100. Ordinary amounts display with up to 2 decimal places; balance/history editors preserve exact imported precision until a meaningful edit.
- **Use another device:** Finerra does not sync devices. Wait for **Saved to file**, close/switch the file on the first device, and wait for the external sync service to finish before opening it on the next device. Alternatively transfer a fresh JSON backup yourself. Only edit from one device at a time; simultaneous or offline cloud-folder changes are not coordinated by Finerra. An older downloaded file remains an older copy. If a save is rejected, keep the newer local file and download the attempted recovery separately; never overwrite the newer file with that recovery automatically.

## Privacy & Your Data

Finerra has no server, no login, and no tracking. It works offline with strict browser security (`connect-src 'none'`, `font-src 'self'`, `script-src 'self'`) and never sends your file over the internet.

When replacing a file with unsaved changes, Finerra validates the incoming file first (rejecting malformed JSON, duplicate keys, duplicate IDs, or broken account references), shows a preview confirmation dialog, lets you download a backup first, and retains the raw original in recovery storage without replacing an older recovery slot. Creating a new file refuses nonempty targets so existing files are never accidentally overwritten. Legacy FINANS copies are recovery-only: download their original JSON, then open the downloaded file in a supported browser. The legacy database remains untouched.

Your numbers stay inside your own `finance-data.json` file, which you can back up, move, or open anytime. You can also export your accounts and self-debt records to CSV files whenever you want.

## Run Locally

If you want to run Finerra on your own computer:

```bash
npm ci
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
npm run verify:browser
```

## CI and releases

The shared [Erra CI contract](docs/CI.md) covers the pinned toolchain, full local gate, pull-request checks, and main-only Pages deployment. Run `npm run verify:ci` after the documented setup. The maintainer verifies required checks in repository settings. See the [release policy](docs/RELEASE.md), [changelog](CHANGELOG.md), and [reliability and device checks](docs/RELIABILITY.md).

© 2026 Ferian Bagaskara. All rights reserved.
