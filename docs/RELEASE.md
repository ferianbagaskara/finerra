# Release policy

Finerra, Gimerra and Filmerra use the same release process while keeping their own versions and domain behavior.

## Versioning

- `package.json.version` is the application version source of truth. Keep both `package-lock.json` version fields synchronized. Finerra currently declares **0.1.0**; it does not display a release number in the UI. Historical implementation phases, Erra token version and data `schemaVersion` are separate concepts, not application versions.
- Stable releases use **MAJOR.MINOR.PATCH**: patch for compatible corrections, minor for backwards-compatible features, major for breaking compatibility (including an intentionally incompatible saved-file contract). Even before 1.0, document changes that break existing data or workflows prominently; preserve safe migration/backup paths.
- Keep an `[Unreleased]` section in [CHANGELOG.md](../CHANGELOG.md), grouped by relevant headings (Added, Changed, Fixed, Security, etc.). Add verified release dates/version headings only when making an actual release. Do not infer historical releases from commit dates or design-system versions.
- A normal improvement PR does **not** bump the version, tag, create a GitHub release or change repository settings. Pages continuously deploys verified main commits; a numbered release is a separate owner-approved action.

## Release checklist

1. Keep the change scoped; preserve the schema, strict file validation, recovery and no-network invariants. Add regressions and an Unreleased entry.
2. Install the pinned toolchain in [CI.md](CI.md); run `npm ci` and `npm run verify:ci`. It includes the offline `check:release` version consistency check. Run `npm audit --omit=dev` and assess any advisories. Record actual test results and limits.
3. Perform the applicable [reliability checklist](RELIABILITY.md): previous shipped build → current build using synthetic data; native picker tests on supported desktop Windows and macOS; mobile/unsupported capability check; safe handoff and recovery. Run non-blocking `npm run benchmark:local` on changes affecting startup, rendering or large histories and compare like-for-like conditions. Do not pass CI based on a timing claim.
4. For a numbered release, choose the version from the actual change scope, update `package.json` and both lockfile version fields in a separate reviewed change (e.g. `npm version <version> --no-git-tag-version`), then move the reviewed Unreleased notes into a version/date heading and create a fresh empty Unreleased section. Re-run the full gate. Never silently revise a published release.
5. Open a PR and wait for **CI / verify** success; deploy must be skipped on PR runs. Verify that the repository's maintainer-configured required check is enforced for main. The workflow alone cannot enforce merge protection. The owner controls merging and any numbered release/tag.
6. After merge, wait for the main push's verify and deploy, inspect the deployed revision and [live app](https://ferianbagaskara.github.io/finerra/) with a synthetic file. Verify asset paths, welcome, existing-file reopen, changed-only save, backup download and no page errors. Only then record any approved numbered release/tag against the verified commit (e.g. `vX.Y.Z`).
7. If a release regresses, stop publication, preserve user files/backups, reproduce with synthetic data, and use a reviewed revert or forward-fix PR with the same full gate. Do not forcibly overwrite data, erase origin storage, downgrade incompatible files, or deploy an old unverified artifact.


## Stable v1.0 candidate (not a published release)

The current application version remains `0.1.0`; schema v1 is a separate contract. Candidate changes are Unreleased. Do not bump, tag, publish or describe v1.0 as stable until the owner approves the numbered release and every relevant gate is complete.

- [ ] Full `verify:ci` passes against the exact candidate and actual prior shipped build; review dependency audit, production assets and hosted PR check.
- [x] Local `verify:compat`: genuine matching Chromium, Firefox and WebKit all passed. Actual versions, capabilities, test results and limitations are recorded in [RELIABILITY.md](RELIABILITY.md). Headless engine success is not native-device support; rerun for the final numbered release.
- [ ] Owner checks native file Create/Open, verified save and reopen on Windows and macOS supported browsers, including actual Chrome/Edge where available, and Android/iOS supported-or-read-only behavior. Use disposable synthetic files. Verify keyboard, short-screen/editor visibility, light/dark, links and no false saved status; include [native screen-reader and 200% browser-zoom checks](ACCESSIBILITY.md#ownerdevice-checks-before-a-numbered-release).
- [ ] Sequential cross-device transfer: verify the latest JSON's schema, IDs, revision, exact imported amounts and SHA-256; test recovery download and newer-file conflict. Keep a distinct backup and wait for external provider sync to finish.
- [ ] Verify main required check enforcement, CI deployment eligibility, hosted main build/deploy, and live Pages asset paths. Record current release SHA and any unresolved limitations. Use a reviewed fix/revert PR for regressions.
- [ ] Owner approves version/date, changelog update, any release/tag, and any domain change separately. Preserve actual license status.

## Optional future origin isolation

Finerra, Gimerra and Filmerra currently occupy different paths on the same Pages origin. Namespaced stores/caches are organizational, not an origin security boundary. Future independent HTTPS hostnames would provide browser-origin separation; no DNS, hostname or redirect change is part of this candidate.

Before changing any origin, coordinate each app's migration separately:

1. Verify owner approval, DNS/HTTPS setup and the intended new origin without disabling the old site. Warn users in advance and allow a backup grace period.
2. On the old origin, finish a verified linked-file save/readback, download the latest JSON and separately export every relevant emergency/older recovery copy. Record schema, stable IDs, revision, exact imported amounts/metadata and SHA-256 for comparison. Do not conflate a recovery attempt with the latest disk file.
3. Close old sessions and wait for external sync/transfer to finish. Open the intended latest file on the new origin with the normal native picker. Browser permissions, preferences, recovery and IndexedDB/Cache Storage **do not migrate automatically** merely because the hostname changes.
4. Verify unchanged file bytes on open, expected displayed values/IDs/revision/precision, one synthetic intended save/readback and new-origin recovery; retain the old copies. Keep the old origin reachable for recovery during the grace period. A premature redirect can strand origin-local recovery before users download it.
5. Only after the owner reviews migration evidence and backup availability consider the redirect/cutover. Do not clear origin storage or write one app's recovery into another app's file.

For startup/base/welcome releases, complete [the portable deployment checklist](PORTABLE_DEPLOYMENT.md), including the exact previous installed-PWA transition. Keep the retirement sw.js endpoint indefinitely; do not remove it as an unused artifact.
