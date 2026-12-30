# Finerra — Build Progress

**Repository:** `ferianbagaskara/finerra` (`https://ferianbagaskara.github.io/finerra/`)
**Current Phase:** Phase 26 — Stable maturity candidate (validation pending publication and owner device checks)
**Stack:** Archetype 1 (React 19 + TS + Vite 6 + Tailwind v4 + Zustand + Recharts v3 + Radix Dialog + Zod + idb-keyval + Vitest)
**License:** All Rights Reserved (`UNLICENSED`, commercial-safe permissive deps only)
**Last Updated:** 2026-12-29

## Milestones
- [x] **Phase 1: Scaffold & Pure Math Engine** — Vite 6 + React 19 + TS + Tailwind v4 (`base: '/finerra/'`) + Vitest + core deps (`zustand`, `zod`, `idb-keyval`, `recharts@^3`, `@radix-ui/react-dialog`, `@fontsource/plus-jakarta-sans`, `lucide-react`, `vite-plugin-pwa`); `src/engine/{types,dates,schema,wealth,selfDebt}.ts` w/ EOM/leap clamping, `schemaVersion: 1`, carryover, MoM `%`, 30-day maturity, unrounded self-debt burn & trends + tests.
- [x] **Phase 2: Client-Side File Lifecycle & Store** — `src/storage/{fileSystem,fallback,conflictGuard,csvExport}.ts` + `src/store/useFinerraStore.ts` (File System Access API, `idb-keyval`, fallback copy, jitter-free conflict guard, CSV exports).
- [x] **Phase 3: Brand, Shell & 4 Core Menus**
  - [x] Wire existing `src/components/Logo.tsx`, `public/favicon.svg`, and Tailwind v4 `@theme` tokens (`src/styles/index.css`)
  - [x] Build `AppShell` (desktop floating pill dock, mobile bottom nav, privacy blur `Shift+H`, file status, `ConflictBanner`, `Toast`)
  - [x] Build `Overview` tab (3 KPIs, single-line `Total wealth` Recharts v3 chart, top-3 `Accounts by liquidity` + hidden count + `View all →`, top-3 `Self-debt` by monthly burn + remaining months + hidden count + `View all →`)
  - [x] Build `Wealth` tab (4 KPIs, bright `Liquidity allocation` bar w/ `#111111` labels, 3 tier tables w/ `Updated` date + maturity pill)
  - [x] Build `Self-Debt` tab (4 KPIs w/ Monthly & Daily Burn, filter pills, 7-column ledger table + mobile card rows)
  - [x] Build `Insights` tab (`6M`/`1Y`/`ALL`, 3 KPIs, 4-line `Wealth journey`, standalone `Monthly wealth growth`, separate `Monthly burn trend` & `Active self-debt items` charts)
- [x] **Phase 4: Radix Drawers/Modals, Shortcuts, PWA & Release**
  - [x] Build `BulkUpdateDrawer` on `@radix-ui/react-dialog` (auto-select, `Enter` next, `Ctrl/Cmd+Enter` save, live delta footer)
  - [x] Build Account CRUD, inline snapshot editor, Self-Debt CRUD (`closed_early` & reopen), and `DataExportsModal` on `@radix-ui/react-dialog` (2-step 5s delete confirm)
  - [x] Wire global keyboard shortcuts (`1`–`4`, `U`, `N`, `Shift+H`, `Esc`) without hijacking text inputs
  - [x] Configure `vite-plugin-pwa` (`start_url`/`scope`: `/finerra/`), strict `<meta>` CSP (`connect-src 'none'`), and verify `.github/workflows/deploy.yml`
- [x] **Phase 5: Document-First Connection Gate & Empty States**
  - [x] Removed in-app sample-data preview/loader; added `createEmptyFinanceData()` factory in `src/engine/schema.ts` (test fixtures strictly in `*.test.ts`)
  - [x] Persisted file-handle metadata, drag-and-drop handle/file extraction, and user-facing Zod/JSON error formatting in `src/storage/fileSystem.ts`
  - [x] Refactored `src/store/useFinerraStore.ts` to gate startup on `isDocumentOpen` with `recentFile`, `continueWithRecentFile()`, `openDroppedFile()`, `createNewFile()`, and `closeActiveDocument()`
  - [x] Rebuilt `src/components/ConnectionGate.tsx` (minimal `[Logo] Finerra` header, conditional `Recent` reconnect panel, two-column dropzone + create grid, single Marigold CTA rule, strict lock footer)
  - [x] Added calm empty states across Overview, Wealth, Self-Debt, and Insights charts (plus 1-month single-dot handling and `Close / Switch file` in `DataExportsModal`)
  - [x] Added dynamic `createExampleFinanceData()` (`src/engine/exampleData.ts` + tests) with client-side test-drive JSON download link and footer in `ConnectionGate.tsx`
  - [x] Updated `docs/PRD.md` Section 4 and unit tests across engine, storage, and store
- [x] **Phase 6: Pre-Release Simplification, Optimization & Security Audit**
  - [x] Moved `PRD.md`, `DESIGN.md`, and `PROGRESS.md` into `docs/` and updated references in `AGENTS.md`, `README.md`, and `.agents/`
  - [x] Pruned unused internal exports across `src/engine/` and `src/storage/`
  - [x] Lazy-loaded workspace shell, 4 tabs, and Radix drawers/modals in `src/App.tsx`; split vendor chunks via `manualChunks` in `vite.config.ts` (entry `61.27 kB`, zero `> 500 kB` warnings)
  - [x] Generated raster PWA PNG icons (`pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`, `apple-touch-icon.png`) and wired into `index.html` & `vite.config.ts`
  - [x] Upgraded `zod` to `^4.6.7` (`npm audit --omit=dev`: 0 vulnerabilities), added 10 MB file-size cap + prototype-pollution stripping + numeric bounds in `schema.ts`, hardened CSP, and added CSV formula-injection protection + tests
- [x] **Phase 7: Light / Dark Mode & UX Polish**
  - [x] Added `+ Add account` Marigold CTA, per-tier `+ Add` triggers, `BulkUpdateDrawer` quick-add sync, and `Self-Debt` header block
  - [x] Added `src/lib/theme.ts`, `src/store/useThemeStore.ts`, `ThemeToggleButton`, and pre-mount `initTheme()` in `src/main.tsx` (`finerra-theme` in `localStorage`, zero inline scripts in `index.html`)
  - [x] Configured Tailwind v4 `@custom-variant dark` and `.dark` semantic token overrides in `src/styles/index.css` keeping `#111111` ink on bright fills
  - [x] Adapted `FinerraLogo`, `ConnectionGate`, `AppShell`, banners, toasts, Radix overlays, and all 5 Recharts v3 charts for Light/Dark contrast
- [x] **Phase 8: EN / ID Language Switching & Locale Formatting**
  - [x] Added zero-dependency typed i18n (`src/i18n/{en,id,index}.ts`), `useLanguageStore`, `LanguageToggleButton`, and pre-mount `initLanguage()` (`finerra-lang` in `localStorage`)
  - [x] Replaced `Easy Finance` with `Financial with Luck` (`en`) / `Ga Bikin Sial Finansial` (`id`); preserved `Overview`, `Wealth`, `Self-Debt`, `Insights`, and `Full-Liquid`, `Semi-Liquid`, `Non-Liquid`
  - [x] Added `en-US` / `id-ID` locale-matched formatting, `formatRemainingMonthsLabel`, and locale-aware IDR input parsing/live formatting across all drawers/modals/pages
  - [x] Updated `AGENTS.md`, `docs/PRD.md`, `README.md`, and added `src/i18n/i18n.test.ts` + extended format/input tests
- [x] **Phase 9: Single-Currency-Per-File & 2-Decimal Precision**
  - [x] Added `src/engine/currency.ts` (8 currencies, `roundTo2`); optional `meta.currency` defaulting to `'IDR'` in `schemaVersion: 1`
  - [x] Updated `selfDebt.ts` to sum unrounded burns and round once to 2 decimals; preserved currency in `conflictGuard.ts` & `useFinerraStore.ts`
  - [x] Added 2-decimal `formatCurrency` & in-progress decimal input helpers; updated CSV exports with `currency` column
  - [x] Added currency selectors in `ConnectionGate` & `DataExportsModal`, width/font polish across KPIs & 7-col table, and synced `README.md` & `docs/PRD.md`
- [x] **Phase 10: File Status Pill, Gear Settings & Quick Save** — Added `FileStatusPill.tsx`, `SettingsPopover.tsx`, `quickSave()`, global `Ctrl+S`/`Cmd+S` shortcut, unit tests, and `README.md` sync.
- [x] **Phase 11: Deployment Blank-Screen Hardening** — Workbox `cleanupOutdatedCaches`/`skipWaiting`/`clientsClaim` + scoped `NavigationRoute`, `recovery.ts`, `ErrorBoundary.tsx`, defensive hydration, `bootNotice`.
- [x] **Phase 12: Scoped Deployment & Startup Recovery Hardening** — Scoped Workbox cache, build ID define, app-only cleanup (`recovery.ts`), `recoverAppCache()` vs 2-step `resetFinerraBrowserData()`, `vite:preloadError` retry cap, preserved incompatible IDB records, handle retention on permission loss, and `public/boot-fallback.js`.
- [x] **Phase 13: Privacy Mode, Sorting & Snapshot Notes** — Hidden charts in Privacy Mode via `PrivacyChartPlaceholder.tsx`, Overview burn caption, pure TS `src/engine/sorting.ts` + `aria-sort` headers, optional `notes?: Record<string, string>` (200-char cap) in `schema.ts`, `BulkUpdateDrawer` notes, Wealth `Note` column, and CSV export.
- [x] **Phase 14: Rebrand to Finerra** — Subpath/PWA/manifest `/finerra/`, Title Case `Finerra` wordmark & copy, `Ga Bikin Sial Finansial` ID catchphrase, zero-legacy `finerra-*` / `finerra-local-db` storage, scoped recovery, and updated docs/tests.
- [x] **Phase 15: All Rights Reserved** — Removed `LICENSE`, set `private: true` / `license: "UNLICENSED"`, updated EN/ID footers (`© 2026 Ferian Bagaskara`), tests, `README.md`, `AGENTS.md`, and `docs/PROGRESS.md`.
- [x] **Phase 16: Erra Design System Alignment** — Shared neutral tokens, `1200px` container, `82px` header, `50px` pill nav, floating mobile dock, `52px` table rows, `560px` forms, viewport-clamped dropdowns, and `docs/DESIGN.md`.
- [x] **Phase 17: Erra Standard Conformance** — Upgraded `vitest` to `^5.1.2`, added fail-closed exact raw UTF-8 baseline checks + exclusive staging + readback verification + `DiskWriteErrorBanner`, safe refresh/resume (`finerra-active-tab`), centered `560px` Welcome/Switch gate, `min-[960px]:` breakpoint, `y=128px` / `min-h-[156px]` KPIs, `scripts/checks/check-quality.mjs`, `scripts/browser/verify-browser.mjs`, and synced docs.
- [x] **Phase 18: v1.5.0 Data Safety & Security Hardening** — Single-transaction atomic IndexedDB working copies (`runAtomic`, `StaleWorkingCopyError`, `PREVIOUS_WORKING_COPY_KEY`), delayed-save epoch/seq guard, validate-before-mutate imports + 560px `ReplaceDocumentDialog`, zero-write Close/Resume, `NonEmptyTargetFileError` on Create/Save As New, non-destructive `legacy.ts` FINANS migration, strict RFC 8259 duplicate-key scanner + duplicate-ID/orphan-ref validation + Zod `jitless: true`, `assetsInlineLimit: 0` font files, exact cache-name ownership, CSP assertions & CI `verify:browser` gate.
- [x] **Phase 19: Comfort & Clarity** — Isolated read-only demo using actual pages; explicit exit and refresh marker; tier examples; progressive account details/history; selected balance updates, historical-note baseline and stale-form guards; actual record recency/coverage; plain-language Self-Debt, currency and save status. Schema, financial formulas and storage adapters unchanged.
- [x] **Phase 20: File-only editing** — Native Create/Open and verified writes only; unsupported browsers have read-only demo/recovery downloads. Legacy clean/dirty drafts are recovery-only. Exact-CAS recovery archive preserves original/previous records, Save As rejects nonempty targets, failed writes block editing, and retries recheck recovery ownership before stream/close. File lifecycle docs and agents updated.
## CI standardization (historical implementation snapshot)
- Added the shared `CI / verify` gate for PRs to main, main pushes and manual checks; Pages upload/deploy is restricted to successful current-main push runs. Manual/PR runs cannot deploy; build token is read-only and deployments are serialized separately.
- Pinned Node/npm, runner, action commits and lockfile Chromium selection; preserved all existing app-specific checks behind `npm run verify:ci`. See [CI contract](CI.md) for local setup, historical-build checks, limitations and maintainer-required branch protection.
- Full `npm run verify:ci` passes on Node 22.24.0/npm 10.9.9: 162 unit tests, production build, 16 original browser groups, 12 UX groups/12 viewport-theme-language configurations, and 6 file-only groups using official Chromium headless shell 161.0.8219.4. Workflow event/permission/rerun tests pass; actionlint passes except its unsupported `queue: max` key, checked against current GitHub docs. Hosted Ubuntu/Pages execution remains pending; no remote publication or settings changed.
## Phase 22 — Erra v1.0.0 adoption
- Pinned generated CSS and offline checksum gate; actual shared tokens now drive shell, typography, theme, cards, controls and dialogs. Existing brand/domain logic and file-only safety preserved. Corrected controlled Radix dialog focus restoration; mobile dock is 62px/48px, mobile text inputs 16px, and explicit stored appearance remains authoritative over new OS default.
- Full `verify:ci` PASS on Node 22.24.0/npm 10.9.9, Chromium headless shell 161.0.8219.4: 162 unit tests, 16 existing + 12 UX + 6 file-only + 17 new Erra groups, including 12 viewport/theme configurations (320/390/768/960/1200/1440), keyboard/form/focus, contrast, nonempty synthetic file and same-origin prior-main build (`31f9dc94a846615676d3af3134aae82639d4c97f`) upgrade. Exact token hash and altered-copy rejection, canonical 457 assertions, production audit zero. No page/CSP/outbound errors. Browser captures before/after retain layout; actual OS picker, physical devices, other browser engines, 200% browser zoom and screen-reader checks are not run.
- [x] **Phase 23: Shared borders and centered change-only balances** — Structural/control/quiet borders, distinct focus ring, centered 560px editor with no account selection; only meaningful changes create snapshots, explicit same-date note edits preserve exact balances, invalid fields and stale/failed writes are guarded. Full verify:ci on Node 22.24.0/npm 10.9.9 and Chromium headless shell 161.0.8219.4: 168 unit tests, all previous browser groups including prior-main upgrade (a64ff797), 550 computed border assertions and 10 bulk scenarios including exact bytes, zero, precision, 320px keyboard, privacy and disk recovery. No schema, financial-formula, workflow or dependency changes; native OS pickers, physical devices and other browser engines not exercised.
- [x] **Phase 24: Reliability** — Independent profile JSON handoff and stale-save recovery; expanded responsive and keyboard regressions; measured one-pass latest-snapshot selection with randomized brute-force equivalence; inline history RED→GREEN precision/no-op/occupied date/stale safety, large-file CI correctness smoke, SemVer/lock/changelog guard, manual device and release checklist. See [RELIABILITY.md](RELIABILITY.md) and [RELEASE.md](RELEASE.md).
- [x] **Phase 25: Shared welcome alignment** — Same Erra safe-centered frame, left title, brand and Settings only, consistent Open/Create/demo/privacy roles; currency and example/recovery extras preserved. Production RED prior build → GREEN on 14 measured configurations, real enlarged font/coarse keyboard and native-like file/recovery/switch/loading journeys; no schema/storage or runtime dependency changes. See DESIGN and CI.
- [x] **Phase 26: Maturity candidate** — Actual six RED persisted-data defects fixed; strict financial drafts and exact no-op/metadata-only saves, guarded queued actions and recovery, compatibility/visual checks, organized scripts, concise user-first README and v1.0/origin-migration checklist. No schema/version/dependency or remote changes. See RELEASE and RELIABILITY.
## Previous file-only verification snapshot
- Typecheck/lint pass; no schema, math, dependency or CSP changes. `npm test`: 162 tests in 20 files.
- Production browser verification: 16 existing groups + 12 UX groups + 6 file-only groups, including 12 EN/ID × light/dark × 320/390/1440 configurations. Exact previous-build upgrade passes; page errors, CSP violations and external requests are empty.
- Actual previous-build tree `090137128c7ea57c1edbbf03a342341661fe8cc6` -> current same-origin build: old browser edit retained, exact raw recovery download, verified new file, original/previous raw records retained.
- `npm audit --omit=dev`: 0 vulnerabilities. Browser tests use synthetic data and persistable OPFS handles instead of native OS picker UI. Physical devices, Safari/Firefox editing, cloud sync and OS picker prompts are not exercised.
