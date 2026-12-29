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
