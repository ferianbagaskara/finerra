# File-only editing and emergency recovery

## Contract
The chosen local JSON is the editable source of truth. A successful write must pass exact raw-baseline checks and exact readback. Existing v1 financial records and actual math are unchanged; the explicit Self-Plan feature adds a versioned v2 format. Finerra does not provide cloud synchronization. Edit from one device at a time, wait for a verified save and the external sync/transfer to finish, then open the latest file on the next device. A raw baseline comparison only sees changes that have actually reached the linked file; it is not a cross-device distributed lock and cannot detect simultaneous/offline edits before a sync provider delivers them.

- Create/Open use native pickers. Unsupported browsers have a read-only demo and recovery downloads only. The shared welcome layout groups recovery and capability warnings before file actions; currency choice applies only to Create. Loading status never enables file actions before hydration.
- No ordinary browser-only create, upload/import, resume, disconnect-to-edit or download-as-save path.
- Old clean and dirty browser copies are **Recovery copy**. Preserve raw text, envelope extensions, original/previous/legacy records. Downloading is not saving the linked file and never clears dirty state.
- Mutation entry points and live UI share `canEditFile`. Permission loss, dirty/error/conflict/unknown baseline pauses all changes, including currency, CRUD and shortcuts.
- Failure capture stays busy until emergency state is published. Never overwrite a newer other-tab recovery. If persistence fails, retain memory and unload protection; block unsafe transitions.
- Recovery Save As only writes empty targets, verifies actual bytes and then activates. Existing older copies are archived by exact version/raw CAS, together with handle selection in one IndexedDB transaction. Downloads and canceled pickers do not authorize cleanup.
- Retry requires the original raw disk baseline and owned recovery CAS before staging and before close. Lost recovery CAS or unknown baseline requires Save As. Never blindly overwrite a changed file.
- Theme/language/session settings and hidden emergency storage are not an editable browser-document fallback.
- All monetary editors share the strict locale-aware amount draft parser. No destructive sanitizing, truncating or clamping; optional empty, explicit zero, invalid and exact unchanged imported values have distinct semantics. Account/purchase Save omits unchanged fields and is a true zero-write no-op if nothing changes. The exact form baseline is rechecked inside serialized mutations; a synchronous submission lock prevents duplicate writes. Retain the same raw file CAS/readback/recovery path.
- Browser storage (localStorage, sessionStorage, IndexedDB, Cache Storage) is scoped to origin, not path. The current GitHub Pages subpaths for Erra apps share an origin. App-specific DB/cache keys avoid accidental namespace overlap but are **not a security boundary**; same-origin script can access sibling app storage on that origin. Native file permissions and CSP do not turn a path into a separate origin. See [release policy: possible future isolation migration](RELEASE.md#optional-future-origin-isolation).

## Self-Plan migration and conversion
- Open v1 with exact raw bytes intact. Ordinary edits remain v1. First explicit plan creation writes v2 with a separately validated array; old clients refuse v2. Do not downgrade even when the plan array is empty; v1 custom fields with the reserved plan name prevent automatic migration. Keep safe unknown extensions, exact imported prices, IDs, notes and original history.
- All plan CRUD uses the same serialized, expected-document, file permission/raw CAS and readback path. Preflight all v2 proposals with the exact raw parser before any writer/recovery journal, including the file size cap; an unchanged plan is a true no-op.
- Purchase conversion uses one verified transaction: remove the selected active plan and add exactly one actual purchase with its stable ID and original plan nested as historical provenance. No account or balance effect. Cancellation or invalid/stale form creates no write; pre-commit disk failures preserve original on disk and separately retain the complete intended conversion in emergency recovery. Post-close uncertainty never claims verified success or reruns automatically. Save recovery only through existing explicit retry/new-file guards.
- JSON backups contain plans and provenance. Existing CSV exports describe actual purchases and balances only.

## Verification
Run existing typecheck/lint/unit/build and `verify:browser`, which includes `scripts/browser/verify-file-only.mjs`. Exercise:
1. Supported Create/Open/edit/exact disk bytes, clean reload without writes and canceled picker.
2. Unsupported browser: no editable file import, no create, no mutating shortcuts; demo stays isolated.
3. Existing clean/dirty drafts, including old envelopes without raw/version, export byte preservation and Save As to an empty native-like handle.
4. Denied permission, failed write/readback, unknown baseline after reload, stale-tab disk and recovery CAS, and nonempty target refusal.
5. Previous/legacy raw recovery retained, no external requests or sibling storage clearing.
6. EN/ID, light/dark, compact viewport, actual forms and changed-only/history edits (no implicit snapshots for unchanged balances, strict amount validation, explicit zero, exact-date note-only updates). Inline snapshot edits preserve imported precision; date-only moves omit unchanged fields and refuse an occupied date; identical same-date add/edit makes no write. Queued stale editors fail before mutation.

7. Initial balance, purchase and resale strict inputs; actual no-op and metadata-only saves preserve exact imported price and raw optional fields, changed values save once and external stale/failed attempts preserve separate recovery.
8. Independent profiles: actual downloaded JSON bytes open unchanged on another profile; simulated completed external transfer rejects a stale pending write, preserving newer bytes and the rejected attempt in a separate recovery journal. Verify the return transfer and unsupported recovery-only download path.

Automated Chromium tests use synthetic data and native-like, persistable OPFS handles as picker stand-ins. They do not prove physical OS picker behavior, cloud-folder sync, Safari/Firefox editing support or real-device behavior.

Follow [RELIABILITY.md](RELIABILITY.md) for native device and sequential handoff checks. Keep rescued conflicts separately; no automatic merge or stale overwrite is offered.

## Simplified welcome and preserved exceptions
Normal welcome has only Open existing file, Create new file and Try demo. Removing recovery controls from that screen does **not** delete old recovery/legacy/incompatible records. Actual pending data opens a separate non-editing safety handoff. Export retains original raw bytes; an acknowledgment only changes visible UI for that mount and never clears the dirty/replacement guard. Reload still shows a pending safety handoff. Safe save-as and a guarded same-file retry remain available there for real failed writes; safe save-as still rejects a nonempty target, verifies readback and archives exact prior bytes. Legacy/incompatible original exports remain export-only. Archived previous copies alone do not force a handoff on healthy file users; they remain exportable from the active File menu → Older recovery copies. Existing Open/Create replacement confirmation and atomic archival remain mandatory after acknowledgment. See [portable deployment](PORTABLE_DEPLOYMENT.md).
