# Reliability and release verification

## Automated gate and scope

Use the pinned tools and full `npm run verify:ci` from [CI.md](CI.md). This is the existing stable workflow job, not a separate blocking check. This pass adds coverage without removing any existing safeguards:

- Independent browser-profile JSON handoff: actual OPFS file writes and exported downloads, exact reopen on another profile, return transfer, and stale pending save rejection after a newer file's bytes have arrived. Confirm newer file remains intact and rejected attempt survives in its own explicitly downloadable recovery journal; unsupported profile stays recovery-only.
- Production welcome and all four views, both themes and EN/ID at 320, 390, 768, 1024 and 1440 px; welcome controls are scroll-reachable, history editing and forms stay within dialogs, keyboard/Escape/focus return, and cancellation does not write. Inline history is also tested for exact imported precision, no-op/format-only saves, strict invalid input, occupied dates, rapid double-click, date-only metadata preservation, explicit zero and stale external recovery. Existing 960/1200 breakpoint, 320×480 balance dialog, security, border roles, and file failure regressions remain.
- Large synthetic file smoke: actual production entry point, all four routes and all account input values present, exact file unchanged until an explicit single balance update; verify one revision/write and unchanged historical records. No elapsed-time assertion.
- Inline save regression RED on public main: unchanged Save altered the actual JSON balance from 200.12345 to 200.12. Strict exact parser reuse and the queued expected-document guard address the issue; seven production scenarios cover EN/ID and 320px, including preservation of newer external bytes. A date move onto an occupied date explicitly fails closed rather than silently deleting the other observation.
- Shared welcome regression measures 14 light/dark desktop/mobile/coarse configurations, including 320×480 natural scroll and real 20px Chromium default font media queries at 1199/1200px plus 320×480 with coarse pointer and 20px default font; role-specific borders, spacing, keyboard Settings and exact Create/Open/Switch/Resume/recovery/unsupported/demo/loading behavior. Existing 20 EN/ID screen/theme configurations stay gated.
- `check:release` checks stable SemVer, both lockfile version fields and Unreleased heading offline. Version bump and tags remain separate release actions.

The optional actual previous build check uses the production `dist` from public main **ce138cb12c4e5298e1fab63875852498bdde8a8d**, not a generated fake. Set `FINERRA_PRE_ERRA_DIST=/path/to/previous/dist` for the existing same-origin file/theme/navigation/sibling-storage upgrade check; the older pre-file-only browser-draft migration has its separate historical baseline option.

## Performance diagnostics (2026-12-29)

From the repository root, with the documented pinned Node/npm and matching Chromium, run `npm run build` then `npm run benchmark:local`. No real user data is read. The script measures current pure engine functions via the existing Vite TypeScript loader, then actual built Finerra at its production base path. It reports the results and asset sizes rather than enforcing timing budgets.

Environment: shared Linux x86_64 cloud computer (9 reported CPUs, concurrent work), Node 22.24.0/npm 10.9.9, Chromium headless shell 161.0.8219.4. Browser 1440×900, light theme, reduced motion, localhost, service worker blocked, three fresh isolated contexts per profile per build. Browser elapsed time is driver action to expected visible target plus two animation frames; it includes automation waits, not full chart animation or a real-device interaction latency measurement. Engine times are five measured calls after one warmup, full monthly series (`ALL`, fixed as-of 2026-12-29).

| Synthetic dataset | Accounts | Monthly snapshots | Purchases | JSON bytes |
| --- | ---: | ---: | ---: | ---: |
| Moderate (5 years) | 30 | 1,800 | 60 | 162,153 |
| Large (10 years) | 100 | 12,000 | 300 | 1,067,070 |

| Browser median, milliseconds | Moderate before → after | Large before → after |
| --- | ---: | ---: |
| Welcome | 183 → 181 | 178 → 137 |
| Open linked file / Overview | 837 → 850 | 1,041 → 904 |
| Wealth | 850 → 850 | 404 → 477 |
| Self-Debt | 867 → 851 | 566 → 498 |
| Insights | 501 → 466 | 1,016 → 552 |
| Update balances editor | 453 → 417 | 507 → 481 |

Large Insights range before: 903–1,601 ms; after: 537–567 ms. Large file open range before: 867–1,419 ms; after: 898–927 ms. Shared machine load and driver waits vary; only the repeated computation and large Insights improvement motivate the optimization, not every fluctuating metric. No claim about lower-end mobiles or remote Pages download time.

| Pure engine median, milliseconds | Moderate before → after | Large before → after |
| --- | ---: | ---: |
| Full wealth history | 17.5 → 2.9 | 716.6 → 30.0 |
| Current summary | 0.5 → 0.1 | 9.8 → 0.8 |

The identified bottleneck was repeatedly scanning all snapshots per account for each evaluation date. Selecting latest records in one pass per date removes that repeated scan; equal-date matches still favor the last input record, account iteration, tier sort, precision and sum order stay the same. Deterministic randomized brute-force reference equivalence covers 32 fixtures, multiple as-of dates/ranges, equal records, future/orphan records, missing accounts, zero, imported precision and very large finite amounts; existing domain tests remain. No change to financial formulas, schema or file adapters. The separate inline integrity fix changes only how validated history edits are admitted to the existing verified pipeline.

Vite build reported 5.63 s → 5.29 s (single observed builds, before the additional inline fix; excludes remaining PWA generation). Before optimization JS was 1,148,608 raw / 330,054 gzip; after engine-only optimization 1,148,623 / 330,048. The combined candidate with the subsequent inline integrity fix built in 4.33 s and emitted 1,151,926 JS bytes raw / 331,004 gzip across 23 files; CSS 51,078 / 9,849 gzip; WOFF2 112,928 bytes across 16 files. These are aggregate emitted asset sizes, not measured initial download size. Large smoke is run by CI for correctness; the optional diagnostics can be rerun for each performance-sensitive release.

## Manual device matrix (not run in headless CI)

Use a disposable synthetic JSON, never a personal finance file. Record device/OS, browser/version, viewport, starting file SHA-256 or copied bytes, and actual results.

| Device / browser | Steps | Expected |
| --- | --- | --- |
| Windows, supported Chromium desktop | Create file via native picker; add account and purchase; update one balance, wait for **Saved to file**, verify JSON on disk; refresh, reopen, deny/cancel picker; backup and switch. | Only intended change saved, one revision, unchanged history, clean reopen adds no writes. Cancel/denial does not create editable browser fallback. |
| macOS, supported Chromium desktop | Transfer latest Windows JSON to a separate local file (or wait for provider sync to finish with Windows editor closed). Open via native picker, verify recorded balances/purchases, change one balance, download backup, transfer back and reopen on Windows. | Dates, currency, IDs, precision, history and extension fields retained; edits round-trip via actual file. |
| Windows/macOS Safari or Firefox where picker/write support is absent | Open welcome, Try demo, attempt Create/Open; test old emergency recovery if available with disposable data. | Unsupported actions disabled, clear help and no editable upload/local-copy fallback. Demo and recovery download only. |
| Real Android and iOS phone/tablet browsers | Check 320/390 and tablet layout, both themes and rotate; check menu, controls, keyboard and visible/scrolled footer. If native direct file access works, repeat disposable picker/save/reopen. Otherwise verify unsupported behavior. | No clipped controls/false saved status. Capability decides editing; no assumed writable mode solely because viewport or browser brand matches. |
| Two supported installations, completed external transfer | Open identical separate synthetic copies A/B; change A and verify save, then deliver A's exact newer bytes to B's linked file while B has an older pending edit. Attempt B's save. | Newer bytes remain intact; B cannot claim saved, recovery remains separately downloadable. Review the newer file and recovery explicitly, without blending histories or blindly replacing files. |

Use a sequential handoff: A finishes editing, confirms **Saved to file**, closes/switches file, external transfer/sync finishes, then B opens the latest version. If both devices edit offline or simultaneously, the app cannot guarantee coordination: raw comparison detects only delivered changes, not a distributed lock or an external provider's unresolved conflict. Keep separate rescue copies and resolve consciously. Never delete old recovery or clear browser storage to make a test pass.

Automated tests use native OPFS files as picker stand-ins, separate profiles and explicit byte delivery. They do **not** exercise OS-native permission UI, real cloud synchronization/USB transfer, physical Windows/macOS/mobile devices, other browser engines, network Pages loading, screen readers or browser zoom. Live PR/main CI status and Pages deployment are separately verified by the maintainer; local success is not proof of publication. Record manual checks honestly before a numbered release.
