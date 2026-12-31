# Erra CI contract v1

Finerra, Gimerra and Filmerra use the same release rules, not the same business logic.
This document describes `.github/workflows/ci.yml`. All three apps use the
existing stable job name `verify`. The owner manages and verifies main branch
protection in repository settings; the workflow itself cannot enforce merging.

## What runs

| Event | `verify` | Upload / deploy |
| --- | --- | --- |
| Pull request targeting `main`, including forks | Full gate on the PR merge revision | Never |
| Push to this app's `main` | Same full gate on the pushed revision | Only after success, from this run |
| Manual **Run workflow**, on any branch | Same full gate | Never |
| Push to another branch or a tag | No run | Never |

There are no path filters or conditional test skips, so documentation-only PRs also
produce the required check. Replacing a PR commit cancels its older verification,
without cancelling a main deployment. Merge queues are not configured; if one is
adopted later, add and verify `merge_group` support before enabling it.

## Pinned tools and one local gate

- Runner: `ubuntu-24.04` (an OS label, not an immutable runner image).
- Node.js: **22.24.0** in `.nvmrc`; bundled npm: **10.9.9** in `packageManager`.
  CI checks both versions before installing. Update these together in a reviewed PR.
- `npm ci` uses the committed `package-lock.json`; no opportunistic lock updates.
- All three currently resolve `playwright-core` **1.66.1**. Install Chromium through
  that local package, not a floating `npx playwright` download or system Chrome.
- Actions are pinned to full commit SHAs with major-version comments. Review action
  updates explicitly; changing a tag alone will not update the pin.

POSIX shell setup (use the matching Node/npm versions in other shells):

```sh
nvm install && nvm use  # or install the exact .nvmrc version without nvm
npm ci
npx --no-install playwright-core install --with-deps chromium
export CHROMIUM_PATH="$(node --input-type=module -e 'import { chromium } from "playwright-core"; console.log(chromium.executablePath())')"
export GIMERRA_CHROME_PATH="$CHROMIUM_PATH"
npm run verify:ci
```

Linux may need permission to install browser OS libraries. The CI workflow uses the
same Chromium executable for every suite, even if the runner has another Chrome.
Only one deployable `dist` build is produced; Filmerra's existing upgrade test also
builds a deliberately different baseline under `.local`, not another deployment.

| App | `verify:ci` preserves |
| --- | --- |
| Finerra | Offline `check:erra` exact token pin and `check:release` version/lock/changelog; typecheck; quality/security/CSP/anti-slop lint; unit tests; build; all `verify:browser` suites (original, UX, file-only, Erra adoption, border roles, changed-only balance updates, inline snapshot integrity, financial form integrity, Self-Plan v2/atomic conversion/navigation, independent-profile portability, welcome geometry and guarded file journeys, large-fixture correctness smoke); `verify:a11y` deterministic native keyboard/reflow/first-use/recovery checks |
| Gimerra | Typecheck; ESLint; unit tests; JSON fixture; anti-slop; build; all app-specific `test:browser` suites, including AI resume, UX, file-only and inline editing |
| Filmerra | Existing `verify` (typecheck, ESLint, unit, JSON fixtures, anti-slop, build), then all app-specific `check:shell` scripts, including migration/upgrade, inline editing and file safety |

No existing test or safety assertion is removed. Run narrower existing commands
while developing, then run the complete gate before asking to merge. Static gates are in `scripts/checks/`, production browser verification in `scripts/browser/`, optional diagnostics in `scripts/bench/`; npm command names are stable. `npm run verify:compat` is an explicit additional release-candidate check requiring matching installed engines, not an unreported skip or new deployment job. The optional external `verify:a11y:axe` uses an independently supplied integrity-pinned QA tool, not a repo dependency; see [accessibility](ACCESSIBILITY.md).

### Historical-build and manual release checks

The default gate preserves the existing upgrade/recovery coverage. It does not
pretend to have tested every historical public release. Finerra's optional
`FINERRA_PREVIOUS_DIST=/path/to/old/dist npm run verify:upgrade` specifically needs
the retained **pre-file-only browser-editing build**, not today's PR base. The actual Self-Plan compatibility check uses `FINERRA_SELF_PLAN_PREVIOUS_DIST=/path/to/previous/dist npm run verify:self-plan-upgrade` for the preceding v1 file-only build and verifies the same profile, raw v1 preservation, explicit v2 plan save, refusal by the old build and exact v2 reopen. For Erra/theme adoption, `FINERRA_PRE_ERRA_DIST=/path/to/previous/dist npm run verify:browser` instead uses the actual prior file-only production build, checking theme and unchanged file through the same origin. Filmerra
also retains its `FILMERRA_V1_DIST`, `FILMERRA_PRE_STANDARD_DIST`,
`FILMERRA_PRE_SAFETY_DIST` and `FILMERRA_PRE_FILE_ONLY_DIST` options for the matching
historical fixtures. Run applicable actual-old-build checks for storage/schema
releases; never manufacture a passing baseline or remove these scripts.

Browser tests use synthetic records and scripted handles. Native OS picker prompts,
physical devices, other browser engines and external cloud-folder synchronization
remain manual checks. A local pass does not prove a GitHub-hosted run succeeded.

## Deployment safety

Verification has only `contents: read`, no secrets or Pages/OIDC write permission,
and checkout does not persist credentials. Fork PRs do not publish. The privileged
`deploy` job never checks out or runs app code and only accepts successful artifacts
from its own trusted `push` to `refs/heads/main` in the original repository. Each
verification attempt uploads a unique artifact name; its job output explicitly
selects that artifact on deployment and on a selective deployment rerun.

Deployments use a separate non-cancelling lock with `queue: max` (up to 100 pending
jobs), so a stale rerun cannot replace the only pending current-main deployment.
If that queue limit is reached, retry the latest main push run. Inside the lock, the workflow reads
main's current SHA and visibly skips a superseded revision (including an old run
rerun). A failed lookup fails closed. This check is not an atomic lock on the Git
branch; a newer main push can still arrive during deployment and will be tested in
its own run. Manual workflow dispatch verifies only. To retry a failed release,
rerun the original current-main push run; do not use a branch/manual run to deploy.
Artifacts expire after one day. Before expiry a failed deployment can be rerun on
its own; after expiry rerun **all jobs** to regenerate and reverify the artifact.

## Maintainer: configure and verify merge protection

1. For each PR, wait for **CI / verify** to pass. Inspect the expanded
   steps, including Chromium checks; `deploy` should be skipped on the PR.
2. The owner checks the existing ruleset or protection for `main` in Settings,
   and creates/updates it only if needed:
   require a pull request and status checks before merging; select **`verify`**
   from GitHub Actions (displayed under workflow **CI**). Use the actual green check
   shown by GitHub rather than typing an assumed combined workflow/job name.
3. Require the branch to be up to date if that is your chosen merge policy. Keep
   required checks enabled for maintainers too unless an explicit bypass is needed.
4. If an old `build` or `scaffold` check was required, replace it with `verify` only
   after the new check has appeared and passed. Avoid a stale required-check name.
5. Confirm protection with a PR containing a failing check: merging should be
   blocked; restore it, obtain a green check, then merge normally.
6. After merge, confirm the main push's `verify` and `deploy` both pass and open the
   existing Pages URL. Do not change Pages source, environment or secrets here.

Until these settings are applied, CI reports failures but cannot prevent a maintainer
from pushing/merging directly. Verify the actual settings periodically; this document intentionally does not
change branch protection, merge a PR, or change live Pages settings.
See [RELEASE.md](RELEASE.md) and [RELIABILITY.md](RELIABILITY.md) for release
and physical-device checks. The large fixture is a correctness smoke, not a
flaky timing budget; `npm run benchmark:local` is optional diagnostics.

Reference: [GitHub Actions concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency).

## Portable-entry and retired-worker gate
`npm run verify:portable-boot` checks the identical production artifact at `/` and `/finerra/`, desktop/mobile and light/dark, all three file/demo actions, explicit switch, writable-file reopen, CSP and sibling-root-worker isolation. It is included in `verify:browser`.
For a release changing startup/worker logic, also build the exact previous production commit in a separate checkout and run `FINERRA_PREVIOUS_DIST=/absolute/old/dist npm run verify:portable-boot`. This must install the original generated Workbox worker before switching the same HTTP origin to the candidate, preserve original JSON/recovery/settings and sibling workers/caches, and verify no forced reload. Do not replace this with a synthetic worker or claim the upgrade check ran when the environment variable was omitted.
