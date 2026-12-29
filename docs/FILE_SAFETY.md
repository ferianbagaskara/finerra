# File-only editing and emergency recovery

## Contract
The chosen local JSON is the editable source of truth. A successful write must pass exact raw-baseline checks and exact readback. Financial schema v1 and math are unchanged. Finerra does not provide cloud synchronization. Edit from one device at a time, wait for a verified save and the external sync/transfer to finish, then open the latest file on the next device. A raw baseline comparison only sees changes that have actually reached the linked file; it is not a cross-device distributed lock and cannot detect simultaneous/offline edits before a sync provider delivers them.

- Create/Open use native pickers. Unsupported browsers have a read-only demo and recovery downloads only. The shared welcome layout groups recovery and capability warnings before file actions; currency choice applies only to Create. Loading status never enables file actions before hydration.
- No ordinary browser-only create, upload/import, resume, disconnect-to-edit or download-as-save path.
- Old clean and dirty browser copies are **Recovery copy**. Preserve raw text, envelope extensions, original/previous/legacy records. Downloading is not saving the linked file and never clears dirty state.
- Mutation entry points and live UI share `canEditFile`. Permission loss, dirty/error/conflict/unknown baseline pauses all changes, including currency, CRUD and shortcuts.
- Failure capture stays busy until emergency state is published. Never overwrite a newer other-tab recovery. If persistence fails, retain memory and unload protection; block unsafe transitions.
- Recovery Save As only writes empty targets, verifies actual bytes and then activates. Existing older copies are archived by exact version/raw CAS, together with handle selection in one IndexedDB transaction. Downloads and canceled pickers do not authorize cleanup.
- Retry requires the original raw disk baseline and owned recovery CAS before staging and before close. Lost recovery CAS or unknown baseline requires Save As. Never blindly overwrite a changed file.
- Theme/language/session settings and hidden emergency storage are not an editable browser-document fallback.

## Verification
Run existing typecheck/lint/unit/build and `verify:browser`, which includes `verify-file-only.mjs`. Exercise:
1. Supported Create/Open/edit/exact disk bytes, clean reload without writes and canceled picker.
2. Unsupported browser: no editable file import, no create, no mutating shortcuts; demo stays isolated.
3. Existing clean/dirty drafts, including old envelopes without raw/version, export byte preservation and Save As to an empty native-like handle.
4. Denied permission, failed write/readback, unknown baseline after reload, stale-tab disk and recovery CAS, and nonempty target refusal.
5. Previous/legacy raw recovery retained, no external requests or sibling storage clearing.
6. EN/ID, light/dark, compact viewport, actual forms and changed-only/history edits (no implicit snapshots for unchanged balances, strict amount validation, explicit zero, exact-date note-only updates). Inline snapshot edits preserve imported precision; date-only moves omit unchanged fields and refuse an occupied date; identical same-date add/edit makes no write. Queued stale editors fail before mutation.

7. Independent profiles: actual downloaded JSON bytes open unchanged on another profile; simulated completed external transfer rejects a stale pending write, preserving newer bytes and the rejected attempt in a separate recovery journal. Verify the return transfer and unsupported recovery-only download path.

Automated Chromium tests use synthetic data and native-like, persistable OPFS handles as picker stand-ins. They do not prove physical OS picker behavior, cloud-folder sync, Safari/Firefox editing support or real-device behavior.

Follow [RELIABILITY.md](RELIABILITY.md) for native device and sequential handoff checks. Keep rescued conflicts separately; no automatic merge or stale overwrite is offered.
