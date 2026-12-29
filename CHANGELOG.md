# Changelog

This log records user-visible and maintenance changes, following the structure of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Application versions follow [Semantic Versioning](https://semver.org/); see [release policy](docs/RELEASE.md). No historical release dates or tags are reconstructed.

## [Unreleased]

### Added
- Independent browser-profile JSON handoff, exact download/reopen and materialized stale-file recovery verification.
- Tablet-width, short-screen welcome, inline history, modal keyboard and large synthetic finance dataset regressions.
- Reproducible local performance diagnostics, release checklist and automated version/lockfile/changelog consistency check.

### Changed
- Align welcome, file switching and loading to shared Erra geometry, responsive control sizes, left-aligned copy, demo and privacy sections. Keep Finerra-specific new-file currency choice, example data, recovery and reconnect actions.
- Wealth history and current summary select the latest snapshot per account in one pass for each evaluation date, preserving exact selection, ordering, totals and history semantics.
- Documented safe cross-device transfer, external synchronization limitations and the physical-device release checks.

### Fixed
- Opening and saving an unchanged inline historical balance no longer rounds imported precision or creates a revision. Formatting-only and same-date identical additions are no-ops; date-only edits retain exact values, IDs, notes and other fields.
- Strict inline snapshot input rejects blank, malformed, negative or unrepresentable balances; explicit zero remains valid. Moving a record to an occupied date no longer silently deletes a different recorded observation.

### Security
- No weakening of file-only editing, exact disk-baseline/readback verification, recovery behavior, strict schema, CSP or deployment permissions.
