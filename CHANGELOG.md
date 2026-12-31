# Changelog

This log records user-visible and maintenance changes, following the structure of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Application versions follow [Semantic Versioning](https://semver.org/); see [release policy](docs/RELEASE.md). No historical release dates or tags are reconstructed.

## [Unreleased]

### Added
- Keyboard-shortcut discovery and a persistent local opt-out for single-key shortcuts, plus direct access to the Wealth account list.
- Keyboard- and touch-accessible chart value summaries and expandable tables in Overview and Insights, removed entirely while amounts are hidden.
- Standalone Self-Plan for not-yet-bought purchases, estimates, optional details and reviewed one-write conversion to actual Self-Debt. Explicit format-v2 upgrade on first plan save; existing v1 records remain intact, and older builds reject v2.
- Required native accessibility verification and optional integrity-pinned external WCAG audit; first-use empty-file guidance without a forced tour.
- Repeatable native-capability and read-only production UI checks for Chromium, Firefox and WebKit, a stable v1.0 candidate checklist and an origin-isolation migration plan.
- Independent browser-profile JSON handoff, exact download/reopen and materialized stale-file recovery verification.
- Tablet-width, short-screen welcome, inline history, modal keyboard and large synthetic finance dataset regressions.
- Reproducible local performance diagnostics, release checklist and automated version/lockfile/changelog consistency check.

### Changed
- Use one portable relative-base build at root or a project prefix. Remove PWA installation and offline caching with a scoped legacy-worker retirement endpoint that preserves files, settings and sibling apps.
- Reduce normal welcome to Open existing file, Create new file and Try demo; actual unsaved/legacy data uses a separate, non-editing safety handoff with explicit acknowledgment and existing safe recovery protections.
- Keep the Erra shell while labelling compact-screen primary tasks, placing first-account and first-plan actions in context, and clarifying current-file handoff and actual balance recency.
- Use readable body-size explanations/errors, truthful recovery-save wording, read-only demo guidance and clearer purchase-cost terms in English and Bahasa Indonesia; full monetary summaries wrap instead of clipping.
- Both navigation docks cap visible slots at four: Overview, Wealth, Self-Debt and More; overflow remains keyboard-accessible with an active marker.
- Share native File/Settings disclosure behavior, skip navigation and currency option rendering across Finerra entry points.
- Organize static checks, browser verification and optional benchmarks by responsibility; keep existing npm commands, public URLs and retained recovery/migration fixtures. Refresh the user-first README.
- Align welcome, file switching and loading to shared Erra geometry, responsive control sizes, left-aligned copy, demo and privacy sections. Keep Finerra-specific new-file currency choice, example data, recovery and reconnect actions.
- Wealth history and current summary select the latest snapshot per account in one pass for each evaluation date, preserving exact selection, ordering, totals and history semantics.
- Documented safe cross-device transfer, external synchronization limitations and the physical-device release checks.

### Fixed
- Short-screen balance editor retains an entirely visible first 44px input before and after webfonts load, with fixed Save/Cancel and a live review disclosure in the scroll body; enlarged browser default text no longer consumes the editor viewport through doubled fixed padding.
- Deferred dialog close restores the opener only when focus has not already moved to another usable workspace control.
- Preserve legal high-magnitude monetary cents passed to the display formatter without an intermediate scaled floating-point rounding error; domain rounding, calculations and exact stored values stay unchanged.
- Compact Wealth tables keep the complete account balance onscreen, with dates under account names and every sort key still available.
- Preserve keyboard focus for inline history and destructive confirmation, expose truthful save/error status and private-value alternatives, and prevent header/popover clipping at enlarged text.
- Normalize native select field appearance across browser engines while retaining native controls and system arrows in forced-colors mode.
- Reject malformed, negative, over-precision or unrepresentable initial balances, purchase prices and resale amounts without silently sanitizing, rounding or clamping. Empty optional amounts and explicit zero remain distinct.
- Account and purchase Save with unchanged fields makes no file write or revision; metadata-only edits preserve exact imported prices and untouched text/extensions. Stale queued forms and repeated submits cannot overwrite a newer mutation.
- Opening and saving an unchanged inline historical balance no longer rounds imported precision or creates a revision. Formatting-only and same-date identical additions are no-ops; date-only edits retain exact values, IDs, notes and other fields.
- Strict inline snapshot input rejects blank, malformed, negative or unrepresentable balances; explicit zero remains valid. Moving a record to an occupied date no longer silently deletes a different recorded observation.

### Security
- No weakening of file-only editing, exact disk-baseline/readback verification, recovery behavior, strict schema, CSP or deployment permissions.
