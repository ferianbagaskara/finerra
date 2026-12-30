# Finerra — Product Requirements Document (PRD)

## 1. Purpose & Local-First Web Guarantee
**Finerra** (`finerra`) is a 100% client-side, zero-backend, zero-telemetry web application built with desktop priority and responsive support for tablets and mobile devices. It tracks personal wealth across three liquidity tiers alongside cash-purchase "self-debt" payoff tracking in a single chosen currency per file (`IDR`, `USD`, `SGD`, `EUR`, `MYR`, `GBP`, `AUD`, or `JPY`).

- **Zero backend & zero telemetry:** All computation and persistence run locally in the browser—no accounts, no cloud database, no analytics, and no remote API calls. Bundles `@fontsource/plus-jakarta-sans` (SIL OFL 1.1, weights `400`–`700`), enforces CSP `connect-src 'none'`, and caches static assets via PWA service worker for offline use.
- **Hosting target:** Static site hosted via GitHub Pages at `https://ferianbagaskara.github.io/finerra/` (`base: '/finerra/'` in Vite and PWA manifest).
- **User-owned portable JSON:** Reads and writes a single `finance-data.json` (`schemaVersion: 1`) stored wherever the user chooses (local folder, personal synced folder, or USB flash drive).

## 2. Brand, Language & Visual System
- **Brand Mark:** **The Liquidity Stack** — geometric `F` built from a dark slate vertical spine (`#1F2937`) and three stepped horizontal rounded bars descending in length (`#38BDF8` Full Liquid, `#34D399` Semi-Liquid, `#FDE047` Non-Liquid).
- **Header:** Displays `[Logo] Finerra` only (no "web app" badge), centered floating pill navigation (`Overview`, `Wealth`, `Self-Debt`, `Insights`), subtle file status (`finance-data.json · Local`), and a single Sunny Marigold (`#F5B82E`) primary CTA button.
- **Everyday Copy (No Accounting Jargon):** Never use the words *amortize*, *amortization*, or *amortisasi*. Use **Payoff**, **Counts down automatically every day**, **% paid off**, and **Paid off** (for completed items) in English; **Lunas** and **Berkurang otomatis setiap hari** in Bahasa Indonesia. Summarize remaining self-debt time strictly in **months** (`6.1 mo left`, `< 1 mo left` in English; `Sisa 6,1 bln`, `Sisa < 1 bln` in Bahasa Indonesia), not days.
- **Brand Catchphrase & Languages (`EN | ID`):** Lightweight client-side switching persisted in `localStorage` (`finerra-lang`, default `en`):
  - English: **Financial with Luck**
  - Bahasa Indonesia: **Ga Bikin Sial Finansial** (preserving `Overview`, `Wealth`, `Self-Debt`, `Insights`, and `Full-Liquid`, `Semi-Liquid`, `Non-Liquid` as-is).
- **Visual System:** **Soft Modern Consumer** (strict anti-slop rules defined in `DESIGN.md`). 90% neutral canvas/surfaces, brighter liquidity colors paired with high-contrast dark text (`#111111`), warm walnut brown for Self-Debt, and Sunny Marigold strictly reserved for primary CTAs.
- **Formatting (`en-US` / `id-ID` locale-matched, 2-decimal precision):** English uses comma thousands and dot decimals (`Rp 32,500,000.00`, `$1,250.50`, `19.9%`, `Dec 24, 2026`, `Rp 32.3M`); Bahasa Indonesia uses dot thousands and comma decimals (`Rp 32.500.000,00`, `$1.250,50`, `19,9%`, `24 Des 2026`, `Rp 32,3jt`). Optional `meta.currency` defaults to `'IDR'` for backward compatibility; changing it updates only the display symbol with zero FX conversion. Changed monetary amounts use strict locale-aware input with up to 2 meaningful decimal places; malformed, negative or unrepresentable amounts are rejected instead of stripped, rounded or clamped. Exact unchanged imported amounts (including beyond 2 decimals) are preserved. Initial and resale amounts distinguish genuinely blank optional input from invalid text and explicit zero; purchase price remains strictly positive. Store plain numbers and `YYYY-MM-DD` dates in `finance-data.json`. Apply `tabular-nums lining-nums` everywhere (no monospace).

## 3. Navigation & 4-Tab Scope (Desktop Priority + Mobile/Tablet Responsive)
1. **Overview (`1`):**
   - **3 KPI cards:** `Total wealth` (with MoM `%`), `Monthly growth`, and `Active self-debt` (active item count + `counts down daily`).
   - **`Total wealth` chart:** Single-line charcoal wealth progression (`6M`/`1Y`/`ALL`), showing tier breakdown on hover tooltip.
   - **`Accounts by liquidity` card:** Up to the **top 3 accounts by balance** per tier, quiet hidden-account counter when >3 exist (`+N more accounts`), and a `View all →` link to **Wealth**.
   - **`Self-debt` preview card:** Up to the **top 3 active items by highest Monthly Burn**, showing monthly burn, `% paid off`, remaining **months** (`6.1 mo left`), walnut-brown progress bar, hidden-item counter (`+N more items`), and a `View all →` link to **Self-Debt**.
2. **Wealth (`2`):** Strictly Wealth-only (zero Self-Debt data, **no Archived accounts feature**).
   - **4 KPI cards:** `Total wealth`, `Full Liquid`, `Semi-Liquid`, `Non-Liquid`.
   - **`Liquidity allocation` bar:** 100% segmented bar in bright Sky Blue (`#38BDF8`), bright Emerald (`#34D399`), and bright Lemon-Gold (`#FDE047`) with crisp dark `#111111` labels.
   - **3 tier tables:** Full comma-separated IDR figures with columns **`Account`**, **`Updated`** (date of latest snapshot), and **`Balance`**, plus footer totals and a 30-day maturity pill on `non_liquid` accounts.
3. **Self-Debt (`3`):** Independent daily payoff ledger (Option B Bridge permanently removed).
   - **4 full-amount KPI cards** (no `Total amortized` card): `Remaining self-debt`, `Active purchase value`, `Monthly burn`, and `Daily burn`.
   - **Toolbar:** Filter pills (`Active debt`, `Paid off`, conditional `Closed early`) + 1-line indicator (`Counts down automatically every day`).
   - **7-column full-amount table:** `Item`, `Bought date`, `Price`, `Remaining`, `Monthly burn`, `Daily burn`, and `Progress` (walnut-brown bar + `% paid off` + remaining months), with bold footer totals.
4. **Insights (`4`):**
   - **Controls:** Page-level `6M` / `1Y` / `ALL` range pills.
   - **3 KPI cards** (no `Best month` card): `Period growth`, `Average monthly growth`, and `Current monthly burn`.
   - **Wealth row:** 4-line `Wealth journey` chart (`Total`, `Full Liquid`, `Semi-Liquid`, `Non-Liquid`) and standalone `Monthly wealth growth` bar chart (no Option B Bridge footer).
   - **Self-Debt trends row (two separate charts):**
     1. **`Monthly burn trend`:** Warm walnut-brown line chart tracking total active monthly burn across each calendar month in the selected range.
     2. **`Active self-debt items`:** Clean vertical bar chart showing the integer count of active self-debt items per month across the selected range.

## 4. Client-Side File Lifecycle
- **File-only editing:** The centered 560px gate follows shared Erra welcome geometry, with Open existing file, the labelled currency for a new file before Create new file, and an isolated read-only Try demo. The loading frame shows status without enabling file actions until hydration; recovery/unsupported/switch states retain their guards and may scroll naturally on short screens. Editing requires a native writable file handle and a verified raw baseline. An uploaded File object, browser draft, missing permission or unsupported picker is not an editable session.
- **Safe resume:** A permitted linked handle may resume with zero writes and a clean base URL. Permission loss returns to the gate. Every old browser draft (clean or dirty) is recovery-only. It is never silently opened, discarded or treated as the latest disk file.
- **Direct saves:** Preserve strict schema v1, extensions, 10MiB/UTF-8/duplicate-key guards, serialized exclusive staging, exact raw conflict checks and exact post-close readback. Only verified disk content can be labelled Saved to file. The app does not provide multi-device synchronization.
- **Failure recovery:** A failed attempted edit is preserved in memory and, when possible, an exact-version emergency IndexedDB copy. All further mutations pause. Retry requires the original known disk baseline and current recovery identity before staging and before close. Unknown/changed baselines use Save recovery to new file instead; no force overwrite is exposed.
- **Old-copy recovery:** Download recovery JSON never clears dirty state or marks a file saved. Save As uses an empty target and exact readback. The old envelope/raw text is archived atomically with active handle selection; a newer other-tab copy fails closed. Previous and legacy recovery originals remain retained. Older copies stay explicitly downloadable.
- **Replacement:** Native-picked JSON is validated before activation. Replacing an unsaved/recovery context requires explicit preview confirmation. The chosen candidate is re-read and readwrite permission checked at activation. Active file changes cannot race a save. File-only contract and failure test matrix: [FILE_SAFETY.md](FILE_SAFETY.md).
- **Unsupported browsers:** Editing/create/open are unavailable; read-only demo and recovery download remain. Instructions explain using a supported desktop browser or transferring the latest JSON, not an editable download/upload fallback.
- **Exports and settings:** Verified active files retain JSON/CSV backups, currency/appearance/language settings and Close / Switch file. Appearance and language remain independent of document editing. Demo is read-only and isolated.

## 5. Desktop Ergonomics & Mobile Responsiveness
- **Desktop shortcuts:** `1`–`4` tab switching, `U` open `BulkUpdateDrawer`, `N` add new account/item, `Shift + H` privacy blur, `Esc` dismiss modal/drawer.
- **Mobile/Tablet:** Compact top header, sticky bottom tab bar, visible privacy-blur toggle button, full-height drawers, and clean stacked/scrollable tables.
- **`BulkUpdateDrawer`:** Auto-select on focus, `Enter` advances to next field, `Ctrl/Cmd + Enter` saves, live projected total & delta footer.
- **Safety UX:** Backdrop-click dismissal on all drawers/modals, 2-step 5-second auto-resetting delete confirmations (deleting an account warns that its snapshot history will be removed), and 2.5s auto-dismiss `Toast` notifications.

## 6. Core Math & Domain Rules
- **Local Calendar Dates (`YYYY-MM-DD`):** Timezone-proof helpers in `src/engine/dates.ts` with end-of-month and leap-year clamping (`2026-01-31 + 1m → 2026-02-28`, `2028-01-31 + 1m → 2028-02-29`).
- **Wealth & Liquidity:**
  - Tiers: `full_liquid`, `semi_liquid`, `non_liquid`.
  - Same-day snapshot upsert per account; untouched accounts carry forward across closed calendar months; current month plots Live Wealth; MoM `%` returns `null` when prior month is missing or `0`.
  - Full account CRUD (unchanged Save is a no-op; patch only intentionally changed fields, including preservation of untouched optional strings/extensions): create, edit (`name`, `tier`, `category`, `maturityDate`), hard delete (2-step confirmation with history warning), inline edit/delete snapshots. Inline add/edit shares strict locale-aware balance validation with bulk; unchanged existing amounts are exact no-ops, date-only moves retain exact balance/notes, moves to an occupied same-account date fail closed, explicit new-date zero records are permitted.
  - 30-day maturity highlight for `non_liquid` accounts maturing within 30 calendar days or already matured.
- **Self-Debt Payoff:**
  - Linear daily countdown over exact calendar days (`boughtDate → refreshDate`).
  - Dynamic `paid_off` status when `today >= refreshDate` (with bonus days counter shown on the Paid off view).
  - Unrounded daily burn summation before rounding once to **2 decimal places** (`Math.round(n * 100) / 100`) for KPI totals.
  - `Monthly burn` = `(dailyBurn * 30)` summed unrounded and rounded once to **2 decimal places** for totals (consistently labeled `30-day equivalent`).
  - Remaining time displayed in months: `remainingDays / 30` rounded to 1 decimal (`6.1 mo left`, or `< 1 mo left` when `0 < remainingDays < 30`).
  - `closed_early` (broken/sold with optional `resalePrice` and realized daily cost) plus one-click *Reopen as active*.
  - Historical trends (`Monthly burn trend` and `Active self-debt items`) evaluated deterministically at each closed calendar month-end (and today for the current month) using each item's `boughtDate`, `refreshDate`, and optional `closedEarlyDate`.


## 8. Comfort and Clarity Update
- **Read-only demo:** The welcome/switch gate offers an explicit in-memory preview of the actual four pages. A narrow view-state provider exposes only sample data, navigation, range and privacy state. No live document hydration, disk-focus check, domain mutation, file menu or currency edit is mounted in preview. A scoped `sessionStorage` marker keeps refresh in preview; blocked session storage refuses preview and retains the example download fallback. Volatile/unpersisted real changes block demo entry with a save/backup explanation; the existing in-memory dirty-copy unload warning stays mounted across preview without performing any storage access. Exit returns to the unchanged live session (or normal safe hydration after a reload). Theme/language remain normal app preferences, not document data.
- **Accounts:** Name, tier examples and initial balance are primary. Optional category/applicable maturity share a disclosure, initially open when populated, with the entered maturity date visible in its summary. The current recorded balance is visible outside the collapsed detailed balance history. No schema or calculation changes.
- **Balance updates:** Directly edit all prefilled actual balances in a centered 560px modal, without account selection or autosave. The changed count, projected totals and atomic write payload contain actual changes only; unchanged/formatting-only values, including imported precision and missing-record zero, do not create history or change recency. Strict locale-aware input rejects blank/malformed, negative, overflow or unrepresentable amounts; explicit zero is valid. Existing exact-date notes can be deliberately corrected on their own, preserving ID/date/balance, while a new-date note requires an actual balance change. Review suggestions mean “no balance recorded this calendar month”, not a claim of incorrectness. Historical edits use that date’s carried balance and exact-date note; the current wealth projection follows the unchanged carry-forward engine. Switching date confirms before discarding edits. Same-session/queued changes require reopening, and existing atomic stale-tab/disk guards still apply.
- **Overview:** Keep three metrics. Show actual latest as-of account record date and monthly coverage, never label today's evaluation date as a data-update date. Explain wealth, balance change versus preceding month-end, and remaining purchase cost; no-history values remain unavailable.
- **Plain language:** Explain Self-Debt as spreading purchase cost over useful life, not real borrowing or actual monthly payments. Explain currency relabelling without conversion. Distinguish disk saves, durable browser copies, volatile copies, reconnect and errors; do not weaken backups, recovery, replacement confirmation, CSP, or JSON validation.
