# File-only editing and emergency recovery

## Contract
The chosen local JSON is the editable source of truth. A successful write must pass exact raw-baseline checks and exact readback. Financial schema v1 and math are unchanged. Finerra does not provide cloud synchronization.

- Create/Open use native pickers. Unsupported browsers have a read-only demo and recovery downloads only.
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
6. EN/ID, light/dark, compact viewport, actual forms and changed-only/history edits (no implicit snapshots for unchanged balances, strict amount validation, explicit zero, exact-date note-only updates).

Automated Chromium tests use synthetic data and native-like, persistable OPFS handles as picker stand-ins. They do not prove physical OS picker behavior, cloud-folder sync, Safari/Firefox editing support or real-device behavior.
