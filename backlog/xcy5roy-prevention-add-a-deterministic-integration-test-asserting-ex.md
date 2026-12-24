---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/data/chart-parts.test.ts", "we:src/plateau/data/charts.test.ts", "we:src/plateau/data/data.css", "we:src/plateau/data/dom.ts", "we:src/plateau/view-docs/render.ts", "we:src/plateau/data/__tests__/dom.test.mjs", "we:src/plateau/view-docs/__tests__/render.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a deterministic integration test asserting explicit period endpoints, zone, and seconds for a short w… (from plateauapp/plateau-app#317 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/data/chart-parts.test.ts:134` — Add a deterministic integration test asserting explicit period endpoints, zone, and seconds for a short window.
2. `we:src/plateau/data/charts.test.ts:4` — Add a deterministic test comparing segment and key identifiers, including omitted zero values and aggregated Other entries.
3. `we:src/plateau/data/data.css:316` — Gate changes with a named key-text assertion and a browser assertion comparing the key swatch with the maximum-intensity cell.
4. `we:src/plateau/data/dom.ts:34` — Add a unit test for `swap`: an equal-looking `we-record-more` button and a plain button with a new handler are both replaced, while the record table's own button is kept. For the class, a mutation run over changed guard predicates in src/plateau/data would flag exemptions tested on one side only.
5. `we:src/plateau/view-docs/render.ts:395` — Add a render test with a badge bound to '' and to '  ' that expects "Not known". Moving the blank-label rule into the shared `badge()` helper would let one test cover every caller.
6. `we:src/plateau/data/chart-parts.test.ts:133` — Add deterministic integration tests for each advertised chart annotation and run them whenever the Frontier UI pin changes.
7. `we:src/plateau/data/chart-parts.test.ts` — Add deterministic rendering assertions for explicit and default time windows, including a short interval with distinct seconds.
8. `we:src/plateau/data/charts.test.ts` — Gate stack rendering with assertions pairing visible segment identifiers and legend identifiers by record.
9. `we:src/plateau/data/data.css:316` — Add a deterministic browser test asserting the key's scale description and computed swatch colour against the darkest cell.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#317@b669fed92265d203f94bbc0d4466a3fd78c4d3bb

## Acceptance

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
