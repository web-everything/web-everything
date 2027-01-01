# Design-First — The Website IS the Spec

> Tier-1 reference. Read before adding or changing any block, plug, or intent.

The documentation website (`src/_data/*.json` + `src/_includes/*-descriptions/*.njk`) is the **source of truth**. Implementation follows the documented API — if something isn't documented yet, **document it first**, then implement.

## The method (every standard)

Author **every** standard the same way. Four steps, research → plan, *before* any `*.json`/`.njk` is written:

1. **Research prior art & feature scope.** Browser standards (MDN / WHATWG / W3C — current, draft, proposal), established libraries (e.g. Floating UI, Mousetrap), framework patterns (React, Vue, Angular, Solid), and the benchmarks tracked in `references/<category-slug>.json` (MD3, Carbon, Radix, Fluent, Apple HIG, WAI-ARIA). **Reuse established terminology** — don't coin a new term when the platform already has one.
   
   **Produce a feature-inventory table:** List every candidate capability the standard might cover. For each feature, assign a **disposition** — `built-in` (we implement in the default), `adapter` (delegate to a third-party lib via an adapter), or `compose` (defer to an existing WE standard, cross-referenced) — plus a **tier** (`1` = ship now, `2` = basic built-in / better via adapter, `3` = defer / adapter-only). This makes scope reviewable at a glance and forces overlap analysis to be concrete. **Adopt a native-first default:** when the web platform provides a standard (CSS Anchor Positioning, Popover API, etc.), the built-in/default implementation should extend and lean on it; third-party libs are opt-in enhancements via adapters, not the baseline.
2. **Verify overlap & relationship.** Grep the existing registries **one entry at a time** (`intents/<id>.json`, `blocks/<id>.json`, `plugs/<id>.json`, `adapters/<id>.json`, `projects/<id>.json`, `semantics/<term-slug>.json`). Classify the new thing against what exists:
   - **duplicates** → stop; extend the existing entry instead.
   - **extends / specializes** an existing standard → note the parent.
   - **composes-with** an existing standard → cross-reference both ways (e.g. positioning composes with Web Portals for top-layer).
   - **net-new** → proceed.
   Watch for phantom references — a name used by an adapter/registry/glossary term but defined nowhere (define it, don't re-invent it).
3. **Determine semantics (term-first).** Identify the terms the standard introduces. Every new term **must** be added to `semantics/<term-slug>.json` (AGENTS.md hard rule 3). Flag collisions with existing terms (e.g. *virtual element* already means comment markers in Web Directives — pick a distinct name).
4. **Plan, then design-first.** Write a plan naming **which layer(s)** to create (see cheat-sheet below) *and* the plugs/implementations that follow. When a standard exists so **many libraries/vendors can interoperate** (e.g. positioning engines, keyboard handlers), prefer a **registry + provider-contract plug** design ("one engine, all consumers delegate via the injector chain") with thin adapters — **do not reimplement** the third-party lib. Draft the spec **with open questions**, and capture every unresolved fork as a backlog **decision work item** (`type: decision`) — the fork, the options, the ruling, and the implementation outline live *in that item* (the plan of record), with a recommended default in bold (not rapid-fire popups). **Do NOT use Claude plan mode / `ExitPlanMode` / a `~/.claude/plans` file to stage a design decision** — the backlog item is where the plan lives; iterate there before writing anything. See [backlog-workflow.md](backlog-workflow.md). Then implement and run the **Definition of Done** (AGENTS.md): `gen:inventory` if you added a block/plug/intent, `check:standards`, affected tests.

## Materialization strategy (plan → discrete homes)

When a standard's design is large (UX catalog, multiple axes, cross-cutting composition), the plan will be too big to keep in context. **Materialize it into discrete, real homes and refine there**, rather than keeping everything in the plan file.

The validated pattern:

1. **Identify discrete deliverables** from the planning phase (research report, intent, block, glossary terms, research topic, etc.).
2. **Extract to their real files** in priority order:
   - Research-heavy standards → `reports/{date}-{title}.md` (assessment, catalogues, citations, research grounding). A major discovery → also add a `researchTopics/<id>.json` entry + corresponding `.njk` description.
   - JSON artifacts → `src/_data/{intents,blocks,semantics,…}/<id>.json` (one file per entry).
   - Descriptions → `src/_includes/{block,plug,research}-descriptions/{id}.njk` (overview, tables, features, interface).
3. **Refine in place.** The website files (`.json` + `.njk`) are the source of truth — edit them directly, not the plan. Plans are scaffolding; website is the spec.
4. **Track decisions.** For standards with many open decisions, add a **Next Steps** section to the report documenting outstanding phases, and an **Open Points Register** listing what's pending decisions (`🔶 DECIDE`), conflicts (`⚠ CONFLICT`), rough edges (`🔨 ROUGH`), or reconciliation needs (`⚠ RECONCILE`). Include the decision ID, condition, and current recommendation. **Then register those open points in the backlog** — one `backlog/<id>.md` per thread with `relatedReport` pointing at the report (the website tracker; see [backlog-workflow.md](backlog-workflow.md)). Lead the report with a clear `# Title` + a one-line `**Point:**` so it can be mirrored as a backlog pointer item (`relatedReport`, no body). **No hidden reports:** every `reports/*.md` must be exposed — either promoted to a `/research/` topic (id = its de-dated slug) or mirrored by a backlog item — and `check:standards` enforces this (see [backlog-workflow.md](backlog-workflow.md) → "Three homes").

**When to materialize:**
- If the plan exceeds **~500 lines**, extract research / roadmaps into a report. Keeps plan focus tight.
- If the standard introduces **5+ new terms**, materialize them into `semantics/<term-slug>.json` as you discover them (not all at once).
- If you uncover a **major discovery** (e.g. a composition pattern shared across multiple standards), create a research topic with a dedicated `.njk` page.

**Example:**
Validation standard research (UX catalog, axis analysis, cross-cutting metas) → extract to `reports/form-validation-standard-assessment.md` + research topic `validation-meta-intent-composition` + intent entry `validation` in `intents/<id>.json` + semantics terms + block metadata. Refine each in place. Plan stays lean as an index / decision tracker.

### Which layer? (taxonomy cheat-sheet)

| If the thing is… | It's a… | Lives in |
|---|---|---|
| A cross-cutting domain / mission | **Project** | `projects/<id>.json` (+ `project-*.njk`) |
| A conformance contract owned by a Project (interfaces, registries, observable states/events) | **Protocol** | `protocols/<id>.json` (registry only); body lives in the owning `project-*.njk`. Catalog at `/protocols/`. |
| A declarative UX/UI profile (the "what") | **Intent** | `intents/<id>.json`. Catalog at `/intents/`. |
| A platform feature an intent needs, tiered per impl (the "can it?") | **Capability** | `capabilities/<id>.json` (vocabulary, borrows Baseline / `web-features` ids) + `capabilityMatrix.json` (the static build-matrix = default provider impl). Catalog at `/capabilities/`. |
| A reusable implementation (the "how") | **Block** | `blocks/<id>.json` (+ `block-descriptions/{id}.njk`) |
| A patch/extension to a browser primitive | **Plug** | `plugs/<id>.json` (+ `plug-descriptions/{id}.njk`) |
| A bridge to a third-party library | **Adapter** | `adapters/<id>.json` (+ `adapter-descriptions/{id}.njk`) |

> **Blocks ship code; Protocols ship contracts.** If the entry has no runnable
> implementation — only interfaces, registry shapes, observable states and events that
> independent vendors must satisfy — it is a **Protocol**, not a Block. Protocols are
> always owned by a Project; their normative body lives inside the owning
> `project-{id}.njk` under a stable `<section id="protocol-{slug}">` anchor, and the
> `protocols/<id>.json` entry is metadata only (used by the `/protocols/` tile index).

**When to create a new project vs adding to an existing one:** A new project is warranted when the concern is genuinely cross-cutting and _would outgrow_ the host project's scope. Ask: "Could this standard apply outside the host project's domain?" If yes — and especially if it may attract its own registries, plugs, and blocks — give it its own project. Example: error recovery applies to HTTP, database, computation, and any mechanism failure — placing it under Web Resources would have constrained it artificially.

A standard often spans layers: an **intent** declares it, a **block** implements it (`implementsIntent`), an **adapter** bridges a library to it. Plan the whole set in step 4.

## Before implementing
1. Check if it's documented in `src/_data/blocks/`, `src/_data/plugs/` or `src/_data/intents/` (one file each).
2. Read the design in `src/_includes/{block|plug}-descriptions/{id}.njk`.
3. Follow the documented API; consult the `designDecisions` field for rationale. If you disagree with a decision, **discuss with the user before changing it**.
4. **Compose, don't hand-roll** (pre-flight before wiring *any* interaction). For every capability a
   standard already covers, you **MUST compose the existing WE trait/behavior** — disclosure →
   `nav:section`, roving focus → `nav:list` — never re-implement it with ad-hoc `addEventListener`
   wiring. Search the trait registry (`registerNavigation` et al., the provided `traits[]` across blocks)
   *first*; a block records what it consumes in `composesBehaviors` (#936). Hand-rolling a covered
   pattern is a **conformance defect, not a style choice** — caught mechanically by the `check:standards`
   block-drift gate, so the pre-flight is the cheap path, not the only one. New behavior is allowed, but
   authored as a *new trait* (a `CustomAttribute`), never per-block event wiring. Statute:
   [platform-decisions.md#compose-dont-handroll](platform-decisions.md#compose-dont-handroll) (#933).

## Block Standard vs. Implementation (Critical Distinction)

**In Web Everything (the standard):**
- ✅ Define **contracts** — registry names, interface shapes, observable states/events, usage patterns
- ✅ Define **decision points** — "teams can register strategies X, Y, or custom Z"
- ✅ Show **pseudocode/signatures** — demonstrate the interface with minimal-to-no impl details
- ✅ Link to **provider patterns** — "CustomCommitmentPolicyRegistry holds providers that implement CommitmentPolicy"
- ❌ Do NOT ship concrete implementation code (FullCommitmentPolicy, DeferredCommitmentPolicy class bodies, etc.)

**In Frontier UI (and other adapters/projects):**
- ✅ Implement concrete strategies (FullCommitmentPolicy, DeferredCommitmentPolicy, SeverityGatedCommitmentPolicy, etc.)
- ✅ Register providers in the registry
- ✅ Bootstrap DI with sensible defaults
- ✅ Add tests, examples, framework-specific bindings

**Example:** The Validation block defines `CustomCommitmentPolicyRegistry` + `CommitmentPolicy` interface (what must exist, what methods, what they return). Frontier UI provides `FullCommitmentPolicy` (write on every input) and `DeferredCommitmentPolicy` (buffer until blur). A hypothetical "OptimisticCommitmentPolicy" could be added by another team — the block never needed to define it.

This keeps the standard lean, stable, and extensible. Implementations compete/vary; the contract stays fixed.

> **The full constellation placement test** (WE / Frontier UI / Plateau — the per-file
> define-vs-deliver cut, the contract-package end-state, managed-offering decomposition) is the
> named rule in [platform-decisions.md → Constellation placement](platform-decisions.md#constellation-placement).
> The "is it a Project/Protocol or just an intent?" bar lives there too. Cite the rule — don't
> re-derive it per decision.

## Data files (canonical specs — query per-entry, don't load whole)

| File | Holds |
|------|-------|
| `blocks/<id>.json` | Block registry: id, type, status, traits, webStandards, events, designDecisions, implementsIntent |
| `intents/<id>.json` | UX protocols: dimensions, contract description, designSystemResearch, lifecycle events |
| `plugs/<id>.json` | Core primitive specs: exports, usage, designDecisions |
| `semantics/<term-slug>.json` | Glossary — see [conventions.md](./conventions.md) |
| `references/<category-slug>.json` | External benchmarks by category |
| `traits.json` · `adapters/<id>.json` · `projects/<id>.json` · `demos/<id>.json` | Supporting registries |

## Research before designing a new block
- **Web standards**: MDN, WHATWG, W3C (current, draft, proposal).
- **Framework patterns**: React, Vue, Angular, Solid, etc.
- **Terminology**: reuse established terms from standards and major frameworks.

## Adding a protocol

A **Protocol** is a conformance-only contract — interfaces, registry shapes, observable states/events, design decisions — that independent vendors implement. Protocols are **owned by a Project**, never by a Block. The Project page is the canonical home; `protocols/<id>.json` is just the discovery surface that backs the `/protocols/` tile index.

1. Identify (or create) the **owning Project**. The owner is the cross-cutting domain whose mission the contract serves (e.g. Error Recovery → Web Reliability, Validation → Web Validation). If no existing project fits, create one — see "When to create a new project" above.
2. Add a file `src/_data/protocols/<id>.json` with:
   - `id` (kebab-case), `name`, `summary` (one line), `status` (lifecycle).
   - `ownedByProject` — must resolve in `projects/<id>.json`.
   - `realizesIntent` — optional; if the protocol gives the technical contract for a UX intent, link it.
   - `anchor` — the in-project section id (default `protocol-{id}`).
3. Write the **normative body inside the owning `project-{ownedByProject}.njk`** under `<section id="{anchor}" class="section-card">`. Include: contract overview, interface shapes (TypeScript), registry usage pattern, observable states/events, design decisions, web standards alignment. Use the same "contracts only, no concrete implementations" rule as blocks.
4. Add any new terms to `semantics/<term-slug>.json`.
5. Concrete implementations of the protocol live in **Blocks** (or adapters/projects like Frontier UI). A block that implements a protocol declares `implementsProtocol: "{protocol-id}"` alongside `implementsIntent`.

## Adding a block
1. Add entry to `blocks/<id>.json` (id, name, status, type, summary, exports, `implementedBy`, dependsOn, `webStandards`, `designDecisions`, optional `frameworkComparison`). A WE block entry is a **block protocol** (a CEM-aligned structural contract — `implementsIntent`/`exports`/`events`/`traits`/`webStandards` — paired with its `block-description.njk` behavioral spec), **not** impl. The impl lives in the canonical `@frontierui/blocks` package: `implementedBy` references it (e.g. `@frontierui/blocks/type-ahead/TypeAheadBehavior.ts`), never a WE-local file (#641 A/A/A; the old `sourcePath` field pointed at a vendored copy and was removed). A contract may precede its impl (`implementedBy` may name a path FUI doesn't carry yet).
2. Create `src/_includes/block-descriptions/{id}.njk` with: overview, **Web Standards Alignment** table, **Framework Research** table (if applicable), features, usage, API reference, exports.
   - **Contracts only:** Define registry names, interface signatures, observable states/events, observable attributes.
   - **Pseudocode/usage patterns:** Show how providers register and are resolved, but do not ship concrete provider implementations (those belong in adapters/projects like Frontier UI).
   - **Examples of what to include:** "Implementations must provide a `CommitmentPolicy` with `shouldCommit(fieldId, value, context): boolean` method." Or: "Built-in strategies: `full` (write on input) and `deferred` (buffer until blur). Custom strategies can be registered via `CustomCommitmentPolicyRegistry.register(name, provider)`."
   - **Examples of what to exclude:** Full class bodies for `FullCommitmentPolicy extends CommitmentPolicy { shouldCommit(...) { return true; } ... }` — that's Frontier UI's job.
3. Add any new terms to `semantics/<term-slug>.json`.

## Adding a plug

When a plug enables **many independent components to delegate to a single provider** (e.g. positioning engines, keyboard handlers, context resolution), use the **registry + provider-contract pattern**: define a `Custom[Name]Registry` global plug that hosts a `Custom[Name]` base class/interface. Each provider (built-in, or third-party via an adapter) implements that one contract and registers by name. Components resolve the registry and call the one interface — so the app ships **one** engine, not duplicates bundled per vendor.

When the registry holds **ordered, competing handlers** (e.g. error recovery, expression parsers, route matchers), use the **first-that-accepts** pattern: the registry iterates registered items in definition order; each item exposes a `try*()` method returning a result or `null`; the first non-null result wins and iteration stops. Registration order is intentional priority — document it. This avoids a custom chain object; the registry's own `values()` iterator is the chain.

Example: `CustomPositioningRegistry` + `CustomPositioner` contract. The default provider drives native CSS Anchor Positioning; `CustomPositioner` is what every adapter (Floating UI, etc.) satisfies. A component never imports Floating UI — it resolves the registry and delegates.

1. Add entry to `plugs/<id>.json` (id, name, type, summary, status, projects).
2. Create `src/_includes/plug-descriptions/{id}.njk` with: overview, **Web Standards Alignment** table, interface/contract definition, **feature inventory** (if applicable), usage (registered + resolved), design decisions (why a registry; native-first rationale; composition boundaries with other standards).
3. Update `plugs/bootstrap.ts` if it becomes a global.
4. Create thin **adapters** that implement the contract; each adapter is an `adapters/<id>.json` entry + `adapter-descriptions/{id}.njk` explaining how it bridges the third-party lib to the plug's interface.

## Adding an intent
Intents are **JSON-only** — there is no `intent-descriptions/` njk dir; the spec renders from an inline HTML `description` field. **Intents describe the UX contract only.** Do not include implementation details (conformance tiers, DI concerns, type shapes, registries) — those belong in the block description.

1. Add entry to `intents/<id>.json`:
   - `id`, `name`, `status` (lifecycle — see below), `summary` (one line).
   - `dimensions` — named axes, each `{ description, values: [...] }`. The dimensions ARE the UX protocol's vocabulary. **Required (at least one).** `check:standards` warns if missing.
   - `description` — inline HTML describing the UX contract: message placement (where do users see output?), severity/outcome (what does each level mean?), interaction states (what can users observe?), composition with other intents. Include a per-level vocabulary that describes what users see/do at control/group/form/nested levels. Do NOT include conformance tiers, DI concerns, type shapes, or registry patterns — move those to the block.
   - Optional: `events` (lifecycle events the intent emits, described at a high level), `designSystemResearch` / `uxResearch` (benchmark comparison), `researchGaps` (open questions).
2. Add any new terms to `semantics/<term-slug>.json`.
3. Link implementing blocks back via `implementsIntent: "{id}"` in `blocks/<id>.json`.

> **Catalog auto-renders.** The `/intents/` tile catalog reads `intents/<id>.json` directly — no extra registry file to maintain. Tiles show name, status badge, summary, and the intent's dimension keys as chips; search filters across name/summary/dimension keys. Keep `summary` scannable (one line, vocabulary-rich) so search hits it. Prefer reusing established `dimensions` key names across related intents where it makes sense (e.g. `level`, `modality`, `mode`, `strategy`, `placement`) so the catalog stays coherent — but introduce a new key freely when the UX axis is genuinely new.

> **Block catalog auto-renders too (`/blocks/`, #627).** The `/blocks/` tile catalog (`src/blocks.njk`, the
> Storybook-equivalent browse surface) reads `blocks/<id>.json` directly — sibling of `/intents/` + `/protocols/`,
> no extra registry. Cards show name, status badge, truncated summary, the `type` (trait surface) chip, and the
> `implementsIntent` chip, linking to the block's `/blocks/{id}/` page. Filters: **trait surface** (`type`) +
> **status** checkboxes + a text search over name/summary/intent. So a new block needs nothing beyond its
> `blocks/<id>.json` entry to appear. The richer per-component surface (live FUI demos via #701, props/token/a11y
> panels) lands on top of this skeleton through the Web Docs pipeline (#623/#626) — this slice is the index only.

> **Authoring a capability (the platform layer beneath intents).** A capability is a platform feature
> an intent depends on, tiered per implementation — *not* a UX preference (that's an intent). Add it to
> `capabilities/<id>.json` with an id that **borrows the Baseline / `web-features` key** (so the vocabulary
> stays bounded, stable, compact, URL-serializable for the edge venue's `?caps=` key). Then add a tier
> for it in **every** impl row of `capabilityMatrix.json` — the build-matrix is a complete (impl ×
> capability) grid, so `tier()` is total; `check:standards` fails if any cell is missing or any
> referenced id is unknown. The tier is one of `native-ok` / `polyfill-ok` / `capability-hard` (the
> substrate report's polyfillability classes). Wire an intent to it via `requiresCapabilities: [...ids]`
> in `intents/<id>.json`. The `/capabilities/` catalog and the `capabilities/` provider both read this same
> JSON — the page can never disagree with the resolver. The provider is the default (build-venue) impl;
> runtime/edge venues swap in their own impls behind the same interface (#208).
>
> **Registering a capability adapter (a new impl).** `capabilityMatrix.json`'s `impls[]` array *is* the
> central **registered capability adapter table** (#206) — ownership distributed (each impl authors its
> row), storage central (registration lives in one enumerable table the provider reads to resolve
> native-first). Adding a new impl is a **single-row registration**: append one row (`id`, human
> `label` + `summary`, optional `native: true` for the substrate, and a `tiers` map covering every
> capability id). The adapter table is the matrix's row source — one source of truth, no duplicated
> capability facts. `check:standards` validates each row as a registration record (required fields,
> unique id, complete tier map, ≤1 native substrate); the provider exposes the rows via `adapters()`.

## Table formats (njk)
```html
<h3>Web Standards Alignment</h3>
<table><tr><th>Standard</th><th>Status</th><th>How We Adopt It</th></tr>
  <tr><td><a href="https://...">API</a></td><td>Baseline 2024</td><td>…</td></tr></table>

<h3>Framework Research</h3>
<table><tr><th>Framework</th><th>Key Patterns Adopted</th></tr>
  <tr><td><a href="https://...">React Router</a></td><td>Loaders, outlets, useParams</td></tr></table>
```

## Block types & status
- **Types**: Store · Parser · Behavior · Directive · Component · Module.
  - **Behavior** — CustomAttribute attached to a DOM element. Cannot act standalone; requires an element host. Use for capabilities that augment existing elements (type-ahead on a listbox, broadcast on a button).
  - **Module** — Standalone injectable service or logic unit. Resolved from the injector chain, not bound to a DOM element. Use for services that are _called by_ other blocks (Resource Loader querying a retry handler).
  - A block that "needs to be added to a DOM element to do anything" → **Behavior**. A block that "is instantiated and called by another block" → **Module**. A standard that "defines what other implementations must satisfy" is **not a block** — it is a **Protocol** (see Adding a protocol below).
- **Status — one canonical lifecycle for blocks AND plugs** (and intents, demos, resources, states):
  `concept` (planned, ~10%) → `draft` (partial, ~50%) → `experimental` (works, unstable, ~60%) → `active` (ready, 100%).
  - ❌ Do **not** use `implemented`, `stable`, `done`, `planned`, `wip` — these are deprecated synonyms; `check:standards` rejects them. (`implemented` → `active`.)
  - Research topics use a separate axis: `open` / `resolved`.
  - `poc` exists only at the coarser **project** level (`projects/<id>.json`), not for blocks/plugs.

## Reference benchmarks (keep Intents comprehensive supersets)
Material Design 3 · Carbon (IBM) · Radix UI · Fluent 2 · Apple HIG · WAI-ARIA. Tracked in `references/<category-slug>.json`.

## Documentation Standards (11ty/Nunjucks)
- Content lives in `src/_data/*.json`; render with `.njk`. Use `{% highlight "typescript" %}` for code; keep snippets short to avoid horizontal overflow.
- Project page = high-level mission + grid of cards; sub-spec pages = dedicated detail pages.
- **New top-level catalog route → add it to the Vite dev-proxy allowlist.** A new `src/*.njk` whose
  permalink introduces a new first path segment (e.g. `/capabilities/`, `/adapters/`) renders on 11ty
  (`:8080`) but **404s on the Vite dev server (`:3000`)** until that segment is added to the proxy
  allowlist alternation in `vite.config.mts` (the `^/(projects|adapters|…)` regex). The 11ty watcher
  picks the new `.njk` up automatically; the Vite proxy does not. `check:standards` guards this — it
  cross-checks every catalog permalink against the proxy config and fails the build on a missing
  segment — but the proxy edit only takes effect on a **Vite restart**, so apply it as you add the page.
