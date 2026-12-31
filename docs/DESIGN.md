# Finerra — Visual Design System (`DESIGN.md`)

## 1. Aesthetic Direction: Soft Modern Consumer (Anti-Slop)
Clean, calm, approachable software craft built on the shared **Erra Design System** neutral family—without corporate banking stiffness or juvenile SaaS clichés. Finerra retains **The Liquidity Stack** mark and **Sunny Marigold** (`#F5B82E`) accent.

### Hard Anti-Slop Rules
- **90 / 8 / 2 Color Ratio:** 90% cool neutrals, 8% surgical semantic data color, 2% primary CTA.
- **Forbidden Patterns:**
  - NO pastel-flooded card backgrounds (cards are pure `#FFFFFF` light / `#171A21` dark).
  - NO decorative area-chart gradients underneath line charts.
  - NO cartoon illustrations, mascots, cover art, or emoji clutter.
  - NO fake greetings, motivational quotes, gamification streaks, or dead controls.
  - NO heavy drop shadows (`shadow-md`/`shadow-lg`/`shadow-xl`) or glassmorphism blurs (`backdrop-blur`).
  - NO white text on bright yellow, bright mint, or bright sky-blue surfaces—always use `#111111` dark ink on bright semantic pills/bars.

## 2. Color Tokens (`@theme` — Shared Erra Neutral Palette)
| Role | Token | Light | Dark | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Canvas** | `--color-canvas` | `#F6F7F9` | `#0F1115` | Page background |
| **Surface** | `--color-surface` | `#FFFFFF` | `#171A21` | Cards, drawers, modals |
| **Elevated** | `--color-elevated` | `#FFFFFF` | `#1E222B` | Popovers, floating pill nav dock, inputs |
| **Subtle** | `--color-subtle` | `#EEF0F3` | `#222731` | Table headers, segmented tracks, hover surfaces, bar tracks |
| **Border** | `--color-border-hairline` | `#E6E8EC` | `#2A303C` | `1px` crisp dividers and card borders |
| **Primary Ink** | `--color-ink-primary` | `#111111` | `#F3F4F6` | Headings, KPI figures, body text |
| **Brand Spine** | `--color-ink-slate` | `#1F2937` | `#F3F4F6` | Logo vertical spine |
| **Muted Ink** | `--color-ink-muted` | `#626B79` | `#9CA3AF` | Secondary labels, dates, metadata |
| **Muted on Subtle** | `--color-ink-muted-subtle` | `#626B79` | `#9CA3AF` | Table headers, inactive segmented controls on `--color-subtle` |
| **Active Pill** | `--color-pill-active` | `#1F2937` | `#F3F4F6` | Active nav, segmented pill, focus ring (`#FFFFFF` / `#111111` ink) |
| **Primary CTA** | `--color-cta-marigold` | `#F5B82E` | `#F5B82E` | Primary action pill button (`#111111` ink) ONLY |
| **CTA Hover** | `--color-cta-marigold-hover` | `#E5A91E` | `#F7C44A` | Hover fill for marigold primary CTA |
| **Full Liquid (Fill / Stroke)** | `--color-tier-full` / `-line` | `#38BDF8` / `#0284C7` | `#38BDF8` / `#38BDF8` | Allocation bar, dots, badges (`#111111` ink on fill), 2px line |
| **Semi-Liquid (Fill / Stroke)** | `--color-tier-semi` / `-line` | `#34D399` / `#059669` | `#34D399` / `#34D399` | Allocation bar, dots, badges (`#111111` ink on fill), 2px line |
| **Non-Liquid (Fill / Stroke)** | `--color-tier-non` / `-line` | `#FDE047` / `#CA8A04` | `#FDE047` / `#FDE047` | Allocation bar, dots, maturity pill (`#111111` ink on fill), 2px line |
| **Self-Debt Primary / Bar** | `--color-debt-walnut` / `-taupe` | `#8B5A2B` / `#B08968` | `#D49A6A` / `#C49A76` | Progress tracks, dots, burn trend line, active items bars |
| **Delta Positive** | `--color-delta-up` | `#059669` | `#34D399` | Growth text / badge pill (`#DCFCE7`/`#065F46`, dark `#122B24`/`#6EE7B7`) |
| **Delta Negative** | `--color-delta-down` | `#DC2626` | `#F87171` | Negative bars, loss deltas, errors (`#FEE2E2`/`#991B1B`, dark `#2F191C`/`#FCA5A5`) |

## 3. Typography & Geometry
- **Font Family:** Locally bundled `'Plus Jakarta Sans', system-ui, sans-serif` (weights `400`, `500`, `600`, `700`).
- **Numbers:** Apply `font-variant-numeric: tabular-nums lining-nums` globally on all currency values, percentages, dates, and table cells. Never use monospace fonts.
- **Scale:**
  - Page Heading: `20px` SemiBold (`600`), `26px` line height, tracking `-0.02em`.
  - KPI Display: `30px` Bold (`700`) on 3-column desktop (`xl:`), `24px` mobile (scaling to `22–26px` on 4-column Wealth/Self-Debt grids so long 2-decimal figures expand cleanly without clipping).
  - Section / Card Title: `16px` SemiBold (`600`), `22px` line height.
  - Body / Nav / Controls: `14px` Regular/Medium/SemiBold (`400`/`500`/`600`).
  - Micro Label / Metadata / Table Header: `12px` Medium (`500`). Task-critical explanations, validation errors, save/recovery and first-use guidance use body-size `14px`, not micro text.
- **Spacing & Controls:**
  - Section & grid gaps: `16px` (`gap-4`); heading-to-KPI gap: `12px` (`gap-3`).
  - Desktop KPI row starts at **`y = 128px`** (`82px` header + `8px` main top padding + `26px` heading + `12px` gap) with **`min-height: 156px`**, expanding naturally for real content.
  - Card padding: `20px` desktop (`min-[960px]:p-5`), `16px` mobile (`p-4`).
  - Controls: `40px` height on desktop (`>= 960px`), `>= 44px` minimum touch targets below `960px`.
  - Table rows: `48–56px` minimum (`h-[52px]` body rows, `h-12` footer rows).
  - Standard forms, dialogs, Welcome & Switch panels: `max-w-[560px]` (`ConnectionGate`, `AccountModal`, `SelfDebtModal`, `DataExportsModal`, `BulkUpdateDrawer`, `ReplaceDocumentDialog`, `ErrorBoundary`).
- **Radii:**
  - Cards & Dialogs: `rounded-3xl` (`24px`) desktop (`>= 960px`), `rounded-2xl` (`16px`) mobile.
  - Floating Nav Dock, Buttons, Popover Segments & Filter Pills: `rounded-full`.
  - Inputs & Table Wrappers: `rounded-xl` (`12px`).
  - Progress Bars & Segmented Bar: `rounded-full` (6px thin tracks; 40px height for `Liquidity allocation` with `#111111` labels inside).

## 4. Brand Mark (`The Liquidity Stack`) & Shell Controls
- Standalone SVG icon (`public/favicon.svg`, `src/components/Logo.tsx`, `viewBox="0 0 64 64"`): dark slate vertical spine (`#1F2937` light / `#E5E7EB` dark) and three stepped horizontal bars (`#38BDF8`, `#34D399`, `#FDE047`).
- Header lockup: `24px` icon + `8px` gap + bold `Finerra` wordmark (`16px`, tracking `-0.015em`; wordmark hides below `380px` so all `44px` controls fit cleanly at `320px`). No sub-badge. The previously published dark-dock and monochrome SVG variants are retained in `public/` as URL-stable brand assets, even though the runtime uses the main logo.
- **File Status Pill:** Neutral outlined pill (`h-10` desktop / `h-11` mobile) with semantic color dot and exact label: `Saved to disk` (emerald), `Local draft` (sky), `Saving…` / `Unsaved changes` / `Reconnect` (amber), `Save error` (rose). Dropdown shows filename, status subtitle, conditional `Retry disk save` / `Reconnect`, `Download backup JSON`, `Data & CSV exports`, and `Close / Switch file`.
- **Settings Popover:** `288px` max viewport-clamped popover with Light / Dark segmented Appearance control, Language (`EN | ID`), and in-app Display Currency selector. Opening one header popover closes the other; `Escape` dismisses and restores trigger focus.

## 5. Responsive Layout Spec
- **Desktop (`>= 960px`):** `max-w-[1200px]` centered container INCLUDING `24px` outer gutters (`px-6`), airy `82px` header (`py-4` + `50px` centered pill nav dock with `40px` inner `14px` tab buttons). Equal side tracks with intrinsic minimums keep the dock centered without colliding at `960px`.
- **Tablet & Mobile (`< 960px`):** `76px` header (`px-4`, `16px` outer gutters), centered floating bottom icon-over-label pill dock (`max-w-[448px]`, 62px dock / 48px touch targets, safe-area inset clearance), viewport-clamped popovers, single-column stacked cards (`rounded-2xl`, `p-4`), Self-Debt 7-column table transforms into structured item cards below `768px`. Zero horizontal overflow down to `320px`.


## Comfort Update: Progressive Disclosure
- Retain the four destinations and Erra shell, neutral styling, three Overview metrics, and 560px forms. Supporting metric copy may increase the card height together; 156px remains a minimum, not a clipping rule.
- Read-only demo uses the actual pages and shell, with a persistent plain-language sample-data banner and a 44px Exit demo control. Do not show inert edit/save buttons or imply sample data is a real saved file.
- Put account name, tier examples and balance first; optional details and detailed balance history use native keyboard-operable disclosures. Existing optional information is visible on open; maturity remains visible in the collapsed summary. Never collapse validation errors out of reach.
- Balance updates use directly editable prefilled amounts with a clear changed-balance and note-only count. No selection toolbar or checkboxes; preserve the explicit batch review and Save. A review suggestion is neutral text, not an alarm or assumed financial problem. Current and historical dates must match the values shown.
- New mobile amount/text inputs use 16px to avoid focus zoom. Monetary forms preserve raw invalid drafts with a clear local validation hint; valid drafts format on blur, and malformed input cannot enable Save. Exact imported amounts remain visible in the editor until explicitly changed. New copy is maintained in English and Bahasa Indonesia. Test both themes and 320px screens, keyboard navigation, errors, and storage failure states.

## File-only welcome and recovery
The shared Erra welcome, switch and hydration frame uses one header brand mark and wordmark plus Settings, an inclusive 1200px header frame (82px desktop / 76px mobile; gutters 24/16), and a safe-centered 560px border-box card with subtle 1px border and no shadow. On tall content, auto margins become zero and the page scrolls naturally from its header. At desktop (`60rem`) use 20px padding / 24px radius / 32px outer vertical padding; mobile uses 16px / 16px / 24px. Title is left-aligned 20px/26px/600, tracking −0.025em; muted 14px/21 subtitle follows by 8px. Open existing file is the filled accent action on normal welcome, Create new file is neutral outlined, and Finerra's labelled new-file currency selector sits immediately before Create. Buttons span the card with 8px gaps, 16px icons, 40px desktop / at least 44px mobile or coarse-pointer controls. The outlined Play demo button is the third action in the same 8px-gap group; its 14px/21 helper follows by 8px. There is no demo divider or example-download action. The final matching divider groups left-aligned privacy/transfer guidance with a 16px HardDrive icon and two paragraphs separated by 4px. No duplicate large in-card logo or slogan/footer. Create/Open remain native-file actions; unsupported browsers see a plain explanation and disabled controls. Recovery copy is a distinct 16px-padded, non-editable state with a 16px/22 recovery title, 14px/21 body, Download recovery JSON and Save recovery to new file. Older recovery copies use a compact disclosure. Use Saved to file only after verified disk content. Explain external sync/JSON transfer plainly; never imply browser recovery synchronizes devices. The read-only demo remains a separate entry point. Actual unsaved/legacy recovery uses a separate exceptional non-editing safety card instead of being mixed with Open/Create/demo. Back to welcome requires explicit acknowledgment and preserves raw copies and guards. Continue/reconnect/recent-file buttons are absent from normal welcome; use explicit Open existing file. and the loading frame shows status only without premature file actions. Real enlarged browser font preferences shift the 60rem breakpoint; the welcome Settings trigger and panel use the same CSS breakpoint/size rules and retain keyboard focus return.


## Erra v1.0.0 token adoption

Pinned source: [Erra Design System v1.0.0, commit `66a6813e332760d8a72698308b22adf4298e4ad7`](https://github.com/ferianbagaskara/erra-design-system/tree/66a6813e332760d8a72698308b22adf4298e4ad7). `src/styles/erra/tokens.css` is its exact generated file (SHA-256 `25536628083ddd5af55b8bc5dd280cb1beb88bf76ef49507bdc58582ca7252f7`), imported once; only local aliases may change. `npm run check:erra` runs offline in `verify:ci`. Shared neutral surfaces, muted/active/brand colors, focus, text-input boundaries, font, frame, header/nav, card/heading/KPI and dialog/control dimensions now resolve shared variables. The Finerra logo, brand-specific financial tier/delta/debt colors, and domain calculations are unchanged. Root `data-brand` and `data-theme` drive the canonical tokens; `.dark` remains synchronized for existing app styles. New visits default to system appearance; the existing `finerra-theme` explicit preference remains authoritative, with blocked storage handled safely.

### Scoped exceptions and evidence
- Financial KPI font sizes adapt to dense 2-decimal amounts and 4-column grids rather than clipping or shrinking all labels. The domain chart palette (including explicit gridline, tier, debt and delta colors) remains independently defined for distinct data series. Revisit on changes to metric precision or chart design.
- The 560px Update Balances dialog uses the same centered, safe-area-inset form as Add Account/Purchase, with scrolling fields and an always-reachable projected total, Cancel and Save footer (short viewport: a fixed Review totals disclosure opens the live summary within the scroll body, with Back to balances restoring the edit position); welcome uses extra padding to separate file/recovery actions. Tiny header hides only the wordmark while keeping the logo and labeled utilities (long localized file-status text may ellipsize; the complete state is in its accessible label and menu, never shrink it below 12px), and navigation has a maximum of four visible slots (Overview, Wealth, Self-Debt, More), with measured fit-based trailing overflow at enlarged text/very narrow mobile widths. More contains Self-Plan and Insights and any overflowed direct destination in stable order; highlight the More trigger for the selected overflow page and mark that item on open. Use the same native disclosure as File and Settings, above mobile dock / below desktop dock, viewport-clamped and scrollable. Never truncate or shrink nav text.
- Boot fallback stays self-contained even when the React/CSS bundle fails. Font and static recovery styles remain local and independent; no remote assets or persistent data migration. Revisit only if bootstrap/recovery contract changes.
- Adoption is not full conformance certification. Automated production comparison, exact file guards and responsive checks are recorded in `docs/PROGRESS.md`; real device/OS picker, screen-reader and physical cloud sync checks remain manual. Review: Finerra maintainer, 29 Dec 2026, on next design revision or change to the above patterns.


### Shared border roles (Erra v1.0.0)
Use a single structural 1px `--erra-color-border` outline on desktop/mobile docks, segmented groups, surfaces/cards, popovers, dialogs and framed tables; Update Balances is centered and uses the same structural outline as other dialogs. Keep meaningful standalone neutral controls (header utilities, secondary buttons, standalone options, forms and explicit Edit) at 1px `--erra-color-control-border`. The explicit snapshot Edit uses the standard 12px input radius; account/purchase name actions remain borderless text links in-place. Filled primary and selected controls, individual nav/segmented options, close X icons, grouped file/exports action rows and text-only actions have no contrasting outer line; transparent reserved borders preserve prior geometry. Keyboard focus is a separate immediate 2px `--erra-color-focus` ring with 2px offset, not a permanent or animated control border. Disabled controls retain role styling but remain disabled. Destructive/warning/recovery outlines and data badges retain their domain-specific semantic colors; native checkboxes retain their browser affordance. Detached boot fallback uses exact local control-border fallback colors if the application CSS is unavailable. No change to the pinned generated tokens or file-write/recovery contract.

### Self-Plan
Use a standalone restrained page: heading and plain explanation, two neutral metric cards, six-column desktop table and compact mobile cards, estimated values right-aligned and privacy-aware. Keep the sole primary Add plan action in desktop header / mobile page header; secondary Edit and explicit Mark as purchased actions do not imply a purchase until the review dialog commits. The 560px Radix dialog follows the existing safe scrolling body and reachable footer, confirms actual purchase details, and discloses the first v1→v2 upgrade. No charts, new brand colors, decorative badges or changes to actual financial pages.

### Accessible shared interaction
Header File and Settings use the same native disclosure behavior and 60rem dock breakpoint. The first keyboard skip bypasses the header without a hash; actual dialogs retain Radix focus management, and ordinary in-place editing returns focus without an extra data mutation. File feedback is a stable, privacy-safe live announcement; invalid financial controls have localized specific names and descriptions. A truly empty Overview shows one first-account action at the top; existing data is never replaced by onboarding. See [ACCESSIBILITY.md](ACCESSIBILITY.md) for the exact interaction contract and verification limits.

## Chart reading and plain language

Overview and all four Insights charts include a 14px latest-plotted-value summary and a native **View chart values** disclosure. The table reuses the plotted series and existing locale/currency formatter; it is mounted only while expanded, scrolls within its own region, and has a caption, row/column headings and visible keyboard focus. No fabricated observations or new calculations. Privacy mode unmounts all value summaries and tables, including accessible names. Keep full two-decimal displayed monetary values with natural wrapping rather than clipped or abbreviated KPIs; stored precision and formulas do not change. Explain Burn and Paid off as useful-life cost concepts, not cash flow or loan payments. Recovery copy status must not claim that disk bytes are unchanged: a write may finish but fail confirmation.

### Task-first responsive action placement
Keep the same Erra frame, navigation, cards and tokens. On compact workspaces, use a labelled primary task at the page heading (not a generic icon-only action), with contextual first-account/first-plan actions when empty. The connected desktop shell retains its normal primary button. Place the existing Add account near the mobile Wealth heading; View accounts jumps directly to the same list. At compact widths, Wealth tables keep Account and Balance in view, with the date below its account and all sort keys retained. Wrap exact long amounts and file names; do not truncate the primary task or rely on hover. System forced colors retain a visible current/focus distinction.
