---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/record-list.njk", "we:src/_includes/block-descriptions/master-detail.njk", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/record-list-harness-contract.md", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic dispatch-observation test and a faulty sample that emits a custom event; requ… (from web-everything/web-everything#8257 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/record-list.njk:32` — Add a deterministic dispatch-observation test and a faulty sample that emits a custom event; require that sample to fail.
2. `we:src/_includes/block-descriptions/record-list.njk:34` — Add measured displacement and edge-width observations, with a deterministic assertion and an excessive-displacement faulty sample.
3. `we:src/_includes/block-descriptions/record-list.njk:34` — Add a deterministic integration vector combining filtering, current state, and an open detail panel, with faulty samples for revealing the row and closing the panel.
4. `we:src/_includes/block-descriptions/master-detail.njk:39` — Extend render-marks with another non-title placement and require a faulty descendant-link matcher to fail its named vector.
5. `we:src/_includes/block-descriptions/record-list.njk:30` — Parameterize the fitting-line test over attribute text and a slotted element, and add a faulty sample that misplaces only slotted state.
6. `we:conformance-vectors/record-list.vectors.ts:167` — Add a deterministic test in we:record-list.vectors.test.ts. For every place that takes a link (row title, action, tile value), it requires a vector for each pair of unsafe address (script, data, mail, user name, password only) and input form (attribute, text, link object).
7. `we:conformance-vectors/record-list.vectors.ts:160` — In the same places-by-forms coverage test, require each link-taking place to have a case for every refusal form (false, refused object, refused attribute), each with a fallback address present.
8. `we:conformance-vectors/record-list.vectors.ts:198` — Add a tile case with a hidden value and a coverage count (noText and notTold on '9 of 12') plus a faulty sample 'shows the partial count of a hidden value'. Back it with a branch-coverage or mutation check on we:record-list.fixture.ts that fails when a model guard can be removed with no red test.
9. `we:src/_includes/block-descriptions/record-list.njk:32` — File a deterministic coverage gate requiring new behavioral guarantees to map to named cases and observable assertions, and add event-dispatch observation for tile interactions and updates.
10. `we:src/_includes/block-descriptions/record-list.njk:34` — File a coverage gate requiring quantitative guarantees to name a measured quantity and bound; add displacement-versus-edge-width assertions to this case.
11. `we:conformance-vectors/detail-panel.vectors.ts:772` — Add an independently premarked-row vector and a deterministic fault-injection test that clears marks not owned by the panel.
12. `we:conformance-vectors/record-list-harness-contract.md` — Instrument component event dispatch in the test harness and require a fault-injection case that introduces a custom activation event to fail.
13. `we:src/_includes/block-descriptions/record-list.njk:34` — Add a cross-component conformance vector with separate assertions for hidden-row preservation and retained panel content, plus faults for each outcome.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8257@448dc5ec89cc1c9f5aff41719d29241e5e55821e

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
