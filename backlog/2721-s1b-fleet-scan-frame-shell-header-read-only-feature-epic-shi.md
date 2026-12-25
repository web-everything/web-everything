---
bornAs: xz2y3i2
kind: story
size: 5
parent: "2705"
status: open
blockedBy: ["2717"]
scope: ["plateau-app:src/feature-tracker/mount.ts", "plateau-app:src/feature-tracker/mount.test.ts", "plateau-app:src/feature-tracker/feature-tracker.css", "plateau-app:src/feature-tracker/scan.ts", "plateau-app:src/feature-tracker/scan.test.ts", "plateau-app:src/feature-tracker/scan.css", "plateau-app:src/feature-tracker/data.ts", "plateau-app:src/feature-tracker/data.test.ts", "plateau-app:src/main.ts", "plateau-app:index.html", "plateau-app:src/feature-tracker/read-model.ts", "plateau-app:src/feature-tracker/read-model.test.ts", "plateau-app:src/plateau/types/backlog/"]
dateOpened: "2026-07-27"
tags: []
---

# S1b · Fleet-scan frame + shell + header (read-only, feature≈epic) — ships first

App shell + fleet header (structural metrics + theme toggle, velocity/forecast shown honest 'no basis yet') + persistent left SCAN listbox with aria-activedescendant nav. Owns the mock fleet data module including the Drain Daemon honesty fix. Renders the K6 no-basis chip. Pre-builds the header banner slot. First usable increment.

## Deliverable
App shell + fleet header (structural metrics + theme toggle; velocity/next-landing shown honest "no basis yet") + a persistent left SCAN: one-line rows (kind glyph, where-the-time-goes segmented bar with a pts text twin, %, filter chips), aria-activedescendant listbox nav (per the DEC keyboard-model). Pre-build the header BANNER SLOT (S8). Owns the mock fleet data module including the Drain Daemon fix. Renders the K6 no-basis forecast chip. SHIPS FIRST — the first usable increment, behind S1a + DEC, before #2691, faking no number.

## FT cases → rendered=yes
S1, S11; F1–F12; K6, K8 (from EDGES), K9.

## Scope — including consumers (grounded against the live repo, not assumed)
- `plateau-app:src/feature-tracker/mount.ts` — new. App-shell/route entry, mirrors the `mountXyz(el: HTMLElement): void` shape every existing screen uses (e.g. `plateau-app:src/backlog-view/backlog-view.ts:700` `export function mountBacklogView(el: HTMLElement): void`).
- `plateau-app:src/feature-tracker/mount.test.ts` — new. Repo convention: every existing screen module ships a co-located test file (`plateau-app:src/backlog-view/backlog-view.test.ts`, `plateau-app:src/backlog-view/mount.test.ts`); `plateau-app:vitest.config.ts` already globs test files under `src/` so no config change is needed. The original scope omitted tests entirely — the sibling slice #2718 (S1a) *did* declare its test files; S1b should match that discipline rather than being the one FT slice that ships untested.
- `plateau-app:src/feature-tracker/feature-tracker.css`
- `plateau-app:src/feature-tracker/scan.ts`
- `plateau-app:src/feature-tracker/scan.test.ts` — new, same rationale as `plateau-app:mount.test.ts`.
- `plateau-app:src/feature-tracker/scan.css`
- `plateau-app:src/feature-tracker/data.ts`
- `plateau-app:src/feature-tracker/data.test.ts` — new, same rationale (`plateau-app:data.ts` is the module that must prove the Drain Daemon honesty fix and the `blk⇒land='gated', no date` invariant — exactly what a unit test is for).
- `plateau-app:src/main.ts` — **added; missing from the original scope.** This is a real, verified consumer, not a hypothetical one: every existing top-level screen is wired into the SPA router here — the product-routes list (`plateau-app:src/main.ts:267`), the breadcrumb labels map (`plateau-app:src/main.ts:298`), a retry-mount function mirroring the Backlog view's own (`plateau-app:src/main.ts:693`), and its dispatch line inside the route-change listener (`plateau-app:src/main.ts:413`, next to the existing Backlog-view dispatch). Nothing renders this screen without these edits.
- `plateau-app:index.html` — **added; missing from the original scope.** Two edits, both grounded on the `/backlog` precedent: (1) a new route `<template>` block with a mount `<div>` inside it, alongside the other route templates (`plateau-app:index.html:495`); (2) a nav entry inside the existing **`#prod-loop` "Plateau Loop" nav section** (`plateau-app:index.html:90-96`, which already holds Backlog / Lane board / Card-state cases — the natural home, since #2705 is itself titled "the Plateau Loop feature-tracking screen").

Confirmed via a live repo scan for `feature-tracker`: only `plateau-app:src/feature-tracker/feature-tracking.webcases.ts` exists today (landed by #2716/S0r). No mount/scan/data modules exist yet, and nothing in `plateau-app:src/main.ts`/`plateau-app:index.html` references the feature-tracker directory — so this is a genuinely new, previously-unrouted screen.

## Decided design
Everything below is either already ratified (cited, not re-opened) or a small implementation default named here per the "never bury a fork" rule — none of it requires unbuilt code to settle.

1. **Interaction frame: MASTER-DETAIL.** Ratified at the epic (#2705) — not reopened here.
2. **Keyboard model: `aria-activedescendant`, per DEC #2719 (ruled 2026-07-27, a `plateau-app:read-model.ts` constant).** This is the one place a naive builder is most likely to go wrong, because **the only rendered reference for this screen (the epic's "Live integrated page" artifact) implements the OLD, superseded default (roving `tabindex`)** — each row gets `tabindex="0"/"-1"` and receives real DOM focus via `.focus()`. The DEC ruling explicitly changed this default *because* of virtualization (S10/#2724): focus must stay on the listbox container so a row leaving/entering the render window never strands it. Concretely, S1b must build:
   - the scan listbox container (`role="listbox"`) itself carries `tabindex="0"` and `aria-activedescendant` pointing at the active row's element id.
   - Each row needs a real, stable `id` attribute (not just the mock's `data-id`) — `aria-activedescendant` targets an element id.
   - Rows carry **no** `tabindex` of their own; arrow/Home/End/Enter keydown handling lives on the **listbox container**, not per-row.
   - The DOM otherwise reuses the mock's structure/CSS classes (list/row/option roles, the where-the-time-goes bar, kind glyph, forecast chip) as a grounded starting point — only the focus/keyboard mechanics change, not the visual layout.
3. **Honest-forecast: the three-branch rule**, already frozen as data in the landed `plateau-app:src/feature-tracker/feature-tracking.webcases.ts:138` (the `FT_FORECAST_RULE` export) by #2716/S0r: PROJECTION (window, never a date) / DELIVERED (real past date only) / ABSENCE (no date — blocked/gated/stalled/below-sample-floor). The Drain Daemon fix below is this rule's concrete acceptance case.
4. **The Drain Daemon honesty bug — a real, verified defect in the reference artifact, not a hypothetical.** The "Live integrated page" mock's own fixture is dishonest on exactly the invariant this slice must enforce: its Drain Daemon entry is flagged blocked (upstream = conveyor) **and** carries a typed future landing date. `plateau-app:data.ts`'s mock fleet fixture must NOT reproduce this: the Drain Daemon row (and every blocked row) must carry a `'gated'` landing state with no date. This is a concrete, testable regression case for `plateau-app:data.test.ts`.
5. **`plateau-app:data.ts` / S1a's `plateau-app:read-model.ts` boundary — don't copy the mock's mutation pattern.** The reference mock derives its blocked/blocking edges by mutating the raw feature objects in place at load time — this is literally "the v3 render-order global bug" #2718/S1a is chartered to kill (a bottleneck-id global as a side-effect of render order). `plateau-app:data.ts` owns only the RAW fixtures — a features array (no pre-computed blocked/blocking edge fields) and an edges list (upstream→downstream pairs) — and must not compute or mutate derived edges itself; that derivation is S1a's pure read-model functions, taking the raw data as input.
6. **Header banner slot (S8) — S1b owns the container, S8 owns the content.** S1b renders an empty, hidden placeholder inside the fleet header with a stable id (structure lifted from the reference mock's bottleneck-banner element). S8 (`plateau-app:src/feature-tracker/banner.ts`, #2723) looks it up by that id and fills/unhides it — the same plain-DOM-id handoff every other mount in this app uses (no bespoke registration API to invent; e.g. `plateau-app:src/main.ts:696` looks up the Backlog view's mount point by id).
7. **Theme toggle — reuse the existing app-wide mechanism, don't invent a screen-local one.** `plateau-app:src/backlog-view/lane-board.ts:60-91` already implements a theme toggle under a shared storage key, explicitly commented **"not a board-scoped name, so a future sibling console screen can read the SAME choice instead of inventing its own key."** An `effectiveTheme()` reader is exported from that module; the small persist/apply helpers are not. **Default (small, low-stakes call, named not buried):** the new mount module imports the exported theme reader and locally re-implements the ~3-line "persist to storage + stamp the theme attribute on the document root" toggle logic against the same literal storage key, rather than exporting the apply-helper + key constant out of `plateau-app:src/backlog-view/lane-board.ts` into a shared module. Reasoning: the duplication is tiny (one string constant + one setter), and extracting a shared theme module would pull `plateau-app:src/backlog-view/lane-board.ts` into this slice's scope for a cosmetic refactor unrelated to its own acceptance. If a **third** screen needs the same toggle, that's the trigger to extract it for real — noting it here so it isn't silently lost.
8. **Route + nav placement:** a new top-level route, nav label "Feature Tracking", inside the existing "Plateau Loop" nav section — see Scope above.

## Interfaces
**Fully specified now** (none of these need unbuilt code):
- The mount module: `export function mountFeatureTracker(el: HTMLElement): void` — same shape as every sibling screen (`plateau-app:src/backlog-view/backlog-view.ts:700`).
- `plateau-app:src/main.ts`: add the new route to the product-routes list (`plateau-app:src/main.ts:267`); add its label to the breadcrumb labels map (`plateau-app:src/main.ts:298`); add a retry-mount function (RAF-retry pattern copied from the Backlog view's own, `plateau-app:src/main.ts:693-701`) and its dispatch line inside the route-change listener (near `plateau-app:src/main.ts:413`).
- `plateau-app:index.html`: a new route `<template>` block (pattern at `plateau-app:index.html:495-498`) + a new nav item inside the `#prod-loop` panel (pattern at `plateau-app:index.html:90-96`).
- `plateau-app:data.ts`: a feature shape carrying at least an id, name, kind ('visual'|'build'), done/total points, a 4-number where-the-time-goes tuple, a blocked flag, and a landing field (`'gated'` or a date/quarter label — DELIVERED-branch only); an exported features array of that shape (no pre-computed blocked/blocking edge fields); an exported edges list of upstream→downstream pairs (see Decided design §5).
- `plateau-app:src/feature-tracker/banner.ts` (S8, consumer, not built by this slice): reads the banner-slot element by id — contract owned and specified here (Decided design §6).

**OPEN — genuinely blocked on #2718 (S1a), not invented here.** S1a's read-model + forecast modules do not exist yet (confirmed by a live repo scan: no such files, and no branch or PR for #2717/#2718/#2719/#2720 in either repo as of this preparation). The narrow surface `plateau-app:scan.ts` must import from them:
  - The forecast-chip vocabulary (text + CSS-class maps per forecast state). The only prior art (the reference mock) is KNOWN to be incomplete: the DEC's `minSampleSlices` ruling (0 = no-basis) requires a **new** state this slice must render as "the K6 no-basis forecast chip," and #2718's own card charters the forecast module to add exactly this. Its exact export names are undecided — pending #2718.
  - The fleet-bottleneck id (or the function that yields it) — #2718's card is explicit that this must be "owned… as a computed value," fixing the reference mock's render-order side-effect bug — so the mock's shape is a proven-wrong pattern to avoid, not a contract to copy. The real export name/shape is #2718's call.
  Per the prep discipline's grounding rule ("cite `path:line` actually opened, never invent an interface you have not read"), this seam is left OPEN rather than guessed. It is exactly what `blockedBy: ["2718"]` already exists to gate — do not start wiring `plateau-app:scan.ts`'s forecast-chip/blocker-flag rendering until #2718 lands; re-read this section against the landed read-model/forecast code before writing that code.

## Tasks
1. Once #2718 lands: confirm the forecast-vocabulary and bottleneck-id shapes against the real read-model/forecast modules and update the OPEN section above if they differ from what's sketched.
2. `plateau-app:data.ts` — author the ≤31-feature mock fixture + its edge list; verify by test that every blocked feature has a `'gated'` landing state with no date (the Drain Daemon regression case).
3. The mount module — app shell: fleet header (structural "Features in flight" count — real; "Fleet throughput"/"Next landing" shown as an honest "no basis yet", not computed), theme toggle (reusing the shared storage key + reader), the empty banner-slot container.
4. `plateau-app:scan.ts` — the persistent left SCAN: filter chips, row rendering (kind glyph, where-the-time-goes segmented bar + pts twin, %, forecast chip), `data-uc` + accessible name per row, wired to `plateau-app:data.ts`.
5. `plateau-app:scan.ts` — `aria-activedescendant` listbox: container tabindex + active-descendant pointer, per-row stable id, arrow/Home/End/Enter keydown on the container (not per-row).
6. Wire `plateau-app:src/main.ts` (routes list, labels, retry-mount function + dispatch) and `plateau-app:index.html` (route template + nav entry).
7. CSS (`plateau-app:feature-tracker.css`, `plateau-app:scan.css`) — port the reference mock's tokens/classes for both themes, keyed off the existing shared theme mechanism (no new theme plumbing).
8. Tests: `plateau-app:data.test.ts` (fixture invariants incl. Drain Daemon), `plateau-app:scan.test.ts` (row rendering, filters, keyboard nav, `data-uc` presence), `plateau-app:mount.test.ts` (behavioral: screen mounts on its route, nav entry present, banner slot present+hidden).

## Done when
- The new route renders the app shell + fleet header + persistent left SCAN; the nav entry under "Plateau Loop" reaches it.
- The mount module exports `mountFeatureTracker(el: HTMLElement): void`; `plateau-app:src/main.ts`/`plateau-app:index.html` wire it exactly like every sibling screen (route, breadcrumb label, template, nav item).
- The ≤31-row scan carries `data-uc` on every row plus an accessible name (aria-label including name/kind/%/velocity-or-none/forecast/blocked/bottleneck, per the reference mock's proven aria-label composition).
- The header shows a real, live "Features in flight" count; "Fleet throughput" and "Next landing" render an honest "no basis yet" — no fabricated number.
- Every blocked feature (including the Drain Daemon fixture) renders a `'gated'` landing state with **no date**; no non-blocked feature is missing a date it should honestly have.
- The K6 no-basis forecast chip renders (using the vocabulary imported from #2718's forecast module, once landed).
- Keyboard nav is `aria-activedescendant`-based: the listbox container (not individual rows) carries focus + tabindex; arrow/Home/End moves the active-descendant pointer and the visual selection; Enter/Space drills into detail. No per-row tabindex.
- Filter chips (all/blocked/visual/build) filter the visible rows and update the pressed state.
- The banner-slot container exists in the DOM (empty/hidden) for #2723/S8 to populate.
- `plateau-app:data.ts`/`plateau-app:scan.ts`/the mount module each have a passing test file; `npm run check:standards` is green (repo-locus prefixes, kind-vocabulary, etc.).
- (Deferred until #2717/#2720/#2735 land — not gating this slice's own build, but its eventual auto-land): the rendered scan matches the frozen v3-integrated annotated baseline pixel-for-pixel in both themes, and the mount-conformance harness's `data-uc` anchor set matches the frozen map. Until that infra exists, this slice lands via normal independent PR review, not the epic's machine-gated autoland.

## Delivery shape
Single slice, lands as its own PR — small enough to land in one piece (10 files, one cohesive screen), no reason to sub-branch it further. **Cannot self-verify against the epic's machine gates yet**: the webcase conformance suite (#2717/S0a), the frozen `data-uc` anchor map (#2720/S0b), and the baseline PNGs (#2735/S0c) are all unbuilt, so the epic's "Acceptance policy" auto-land path (webcase conformance + visual-diff-to-baseline + behavioral gate) has nothing to run against yet for ANY FT slice, not just this one. This slice therefore lands via the standard independent-review PR path (per `we:docs/agent/delivery-loop.md`), same as #2716/S0r already did (plateau-app PR #115). Re-baselining against the frozen target once S0b/S0c land is a follow-up, not a blocker to landing S1b itself.

## Readiness — preparation verdict
**Prepared, with one explicitly-open seam — not silently invented, and already correctly gated.** Every checklist item (scope+consumers, size basis, testable Done-when, decided design, tasks, delivery shape) is grounded against the live repo above. The one item this preparation could NOT complete honestly is part of item 5 (interfaces at every seam): the exact forecast-vocabulary/bottleneck-id shapes S1a's read-model/forecast modules will export, because that code does not exist yet (verified: no file, no branch, no PR for #2717/#2718/#2719/#2720 as of 2026-08-15). The only available reference (the epic's ratified mock artifact) is confirmed stale on exactly this seam — it uses the pre-DEC roving-tabindex keyboard model, a mutation-based edge derivation #2718 is chartered to remove, a render-order-dependent bottleneck global #2718 is chartered to fix, and a forecast-vocabulary map missing the no-basis state the DEC's `minSampleSlices` ruling requires — so citing its shapes as a contract would be exactly the "confident wrong contract" the prep discipline forbids. This gap is **already correctly tracked**: `blockedBy: ["2718", "2719"]` (2719/DEC is resolved; 2718/S1a is not) already prevents a build from starting before it's resolved, so **no new blocker item is filed** — #2718 itself is that blocker. Everything else in this card is real, buildable work; only the narrow forecast-vocabulary/bottleneck-id import in `plateau-app:scan.ts` needs a final check against #2718's landed code before it's wired up (see Interfaces → OPEN, and Tasks #1).

## Step of the redrawn feature screen (2026-12-25): 1 of 4, how far and what holds it

The "By topic" tab of Backlog becomes "Features": a list and a feature page. Until features are marked, the rows are the open epics with parts (2705 allows this interim, "feature≈epic"; the ratified rule of 2691 is unchanged). An epic inside another epic has its own row and names its parent. A total over features counts each item once, never the sum of the rows. Other items with parts get no row; those with no epic above them are counted in one line, "Not under an epic". Once features are marked, group by the nearest one and put the rest under "Unassigned". This step also takes the demands of 2718 (all of them except the forecast, which is step 3: one source of numbers and the bottleneck id) and of 2726 (the part rollup), as written in backlog/2718 and backlog/2726, where the new shell does not already provide them. Dropped items are shown apart from finished ones (status closed against resolved). The date reads "No basis yet". Check: finished + dropped + left = all parts, and the groups add up to the total. Its one prerequisite, 2717 (inherited from 2718), is resolved; it waits only for its place after the live pages and Reports.

## Checks this step keeps

These are things to test. They add no merge gate of their own: the view files are on the light path (operator setting plateau.deliveryPath.light, 2026-12-19). The required `test` check stays, and CI, credentials, deploys and merge-path files stay on the full path. A failed check, or a difference from the drawing, opens a fix owned by the Plateau lead.

- Each interaction of this step is asserted to actually fire, not just to be present in the page (from 2730).
- Both themes and a narrow screen: no sideways scroll of the page, every signal colour has a text or accessible twin (tested), and a theme change redraws every drawing (from 2734).
- After the merge, designer compares the running page with the redrawn feature screen of 2026-12-25 (kept with the design notes, not in this repository) across the states it renders, in both themes and both screen sizes; no automatic check compares this screen yet (item 2811 covers the console board only).
- Empty, loading and error states are honest, including first run, a filter that leaves nothing (with clear filter, which returns to All) and all resolved, with no stale totals (from 2722). Loading is announced to assistive technology, the error state has a Retry button that asks once per press, and where several states apply the first of these wins: loading, error, empty, all resolved, nothing left by the filter, first run.
- A relabelled or wrong screen counts as a difference in designer's comparison; dates shown are matched as ISO, "Mon DD", "in N wks", "QN" or month names (from 2720).
- A very long list keeps focus and selection correct when moving by keyboard past what is first shown (from 2724 and 2730).
- A change to the approved look is still an explicit commit a person approved, never silent.
- `plateau:index.html` is outside the light path: leave it out of this step, or land that change on the full path.

