---
description: Core engineering guardrails, Archetype 1 stack constraints, approved community skills, and verification rules for Finerra (finerra).
---

# Finerra — Agent Operating Rules

## 1. Source of Truth & Precedence
Before writing code, consult:
- `docs/PRD.md` — functional requirements, exact five-destination scope and four-slot navigation, and domain math.
- `docs/DESIGN.md` — pinned Erra tokens, approved app-specific exceptions, and anti-slop rules. Map local styles to shared tokens; vendor `src/styles/erra/tokens.css` byte-for-byte only on an approved version change.
- `docs/PROGRESS.md` — active phase, completed items, and next step.
- **Precedence:** Project specs (`docs/PRD.md`, `docs/DESIGN.md`, `AGENTS.md`, and custom `.agents/skills/{anti-slop-ui,antigravity-orchestrator,finerra-domain-math}`) override third-party community skills whenever rules conflict. Ignore Next.js/SSR/backend/locale-auto-detection guidance from external skills.

## 2. Approved Third-Party Skills (MIT Only)
Keep `.agents/skills/` lean—install only these targeted MIT-licensed community skills (review each `SKILL.md` and any bundled scripts before committing; never install full overlapping packs):
- `vercel-labs/agent-skills` → `web-design-guidelines`: Accessibility (`aria-label`, `:focus-visible`, keyboard handling, touch targets, `prefers-reduced-motion`). Defer to `docs/PRD.md` on `en-US` / `id-ID` locale-matched formatting.
- `vercel-labs/agent-skills` → `vercel-react-best-practices`: Client-side React 19 re-render discipline (especially `BulkUpdateDrawer`), render-time derivation, and bundle hygiene. Ignore SSR/Next.js/RSC sections.
- `rekryt/skill-tailwind`: Tailwind CSS v4 implementation layer (`@theme`, CSS-first config, v3-to-v4 migration traps). Defer visual tokens strictly to `docs/DESIGN.md`.
- `addyosmani/agent-skills` → `test-driven-development`: Red-green-refactor discipline for pure math (`src/engine/`) and storage/conflict guard logic (`src/storage/`).
- `addyosmani/agent-skills` → `debugging-and-error-recovery`: Structured root-cause triage (*reproduce → localize → reduce → fix → guard*) when builds or tests fail.

## 3. Hard Invariants (Never Violate)
1. **Zero Network Traffic & Strict CSP:** Never add `fetch()`, analytics, remote fonts, CDNs, or backend SDKs. Enforce CSP `connect-src 'none'`, `font-src 'self'`, and `script-src 'self'` (no `'unsafe-eval'`) via `<meta http-equiv="Content-Security-Policy">` in `index.html`. Emit font assets as files (`build.assetsInlineLimit: 0`) and keep Zod `z.config({ jitless: true })` configured before schemas are constructed.
2. **Portable static deployment:** Keep Vite `base: './'`, self-hosted relative assets and the three-action welcome. Before changing boot, cache cleanup or welcome handoff, read `docs/PORTABLE_DEPLOYMENT.md` and run its root/prefix and exact-old-worker checks. Retain `public/sw.js` as the permanent narrowly scoped retirement endpoint; it does not install a new PWA. Keep existing raw-data guards and the separate exceptional rescue.
3. **Archetype 1 Stack Rules:**
   - **Tailwind CSS v4 only:** Configure via `@tailwindcss/vite` and `@theme` in `src/styles/index.css`. Never create `tailwind.config.js`, `postcss.config.js`, or install Tailwind v3 plugins.
   - **Recharts v3+:** Pin `recharts` `^3.0.0`. Always wrap `ResponsiveContainer` inside a parent with an explicit pixel height (`h-[240px]`, `h-[280px]`) to prevent zero-height collapse.
   - **Radix Dialog Primitives:** Build `BulkUpdateDrawer`, account/purchase CRUD modals, and confirmation dialogs on `@radix-ui/react-dialog`—never hand-roll focus traps or backdrop scroll locks.
4. **Permissive Commercial-Safe Licenses Only:** Keep `"private": true` and `"license": "UNLICENSED"` in `package.json` (All Rights Reserved). Only install packages under `MIT`, `Apache-2.0`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, or `SIL OFL 1.1`. Never add `GPL`, `AGPL`, `LGPL`, `SSPL`, or non-commercial dependencies.
5. **Terminology Guardrail:** Never write `amortize`, `amortization`, `amortisasi`, `Total net worth`, `Liquidity journey`, `Best month`, `Total amortized`, `Archived accounts`, `Option B Bridge`, or a `web app` header badge anywhere in UI copy or labels.
6. **Pure Math Separation:** All date, wealth carryover, MoM `%`, and self-debt payoff formulas MUST live in `src/engine/` with zero React/DOM imports and full Vitest coverage.
7. **Timezone-Proof Dates:** Never use `new Date("YYYY-MM-DD")` or `toISOString().slice(0, 10)` for local calendar logic. Always use `src/engine/dates.ts`.
8. **Strict Schema & Fail-Closed File Safety:** Persist `finance-data.json` with versioned `schemaVersion: 1 | 2` validated by `zod` (`jitless: true`, rejecting duplicate JSON object keys, duplicate IDs, and orphan `snapshot.accountId` references while preserving safe unknown extension fields). For Self-Plan, apply the versioned migration, independent-plan math and atomic verified purchase-conversion rules in `docs/PRD.md` and `docs/FILE_SAFETY.md`. Use file-only editing; browser data is emergency recovery only. On storage, startup, shortcuts or file-UI changes, read `docs/FILE_SAFETY.md` and preserve its exact-CAS recovery/permission/write-readback contract. Validate candidate files before altering active data/handles, require confirmation when replacing dirty/errored copies, refuse nonempty targets on Create New / Save As New even when an obsolete caller requests overwrite, keep scoped cache names exact (never substring match `'finerra'`), and never call origin-wide `localStorage.clear()` / `sessionStorage.clear()`. All disk writes stay serialized, verify exact raw UTF-8 baseline before/during exclusive staged write, verify disk readback after `close()`, and never prompt in background saves. Monetary editors use `src/lib/amountDraft.ts`: strict locale parsing, optional blank distinct from malformed and zero, exact unchanged imported amounts, changed-only patches and no-op saves. (See FILE_SAFETY for financial form regressions.)
9. **Accessible UI:** For header, first-use, file-status and form/dialog changes, read `docs/ACCESSIBILITY.md`; preserve native disclosure/skip/focus and privacy-safe feedback, and pass `npm run verify:a11y`.
10. **Anti-Slop UI Compliance:** Activate `.agents/skills/anti-slop-ui/SKILL.md` for every edit in `src/components/` or `src/pages/`. Enforce `#111111` ink on bright fills (`#38BDF8`, `#34D399`, `#FDE047`, `#F5B82E`).

## 4. Mandatory Verification Loop
Before marking any task complete, all checks must pass with zero errors:
```bash
npm run check:erra     # exact shared design token provenance
npm run typecheck      # tsc --noEmit
npm run lint           # scripts/checks/check-quality.mjs (anti-slop, CSP, zero-network, invariants)
npm test               # vitest run
npm run build          # vite build
npm run verify:browser # scripts/browser/verify-browser.mjs (responsive/theme/storage/FS regressions)
npm run verify:a11y    # deterministic native keyboard/reflow/first-use/recovery checks
```

## 5. Workflow Hygiene
- Follow `.agents/skills/antigravity-orchestrator/SKILL.md` for milestone planning and clean handoffs.
- Update `docs/PROGRESS.md` at the end of each completed milestone and keep it under 80 lines.
