---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/__tests__/record-list.vectors.test.ts", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Move these addresses into the suite as cases for both action inputs, from one shared list of bad… (from web-everything/web-everything#8001 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-list.vectors.ts:78` — Move these addresses into the suite as cases for both action inputs, from one shared list of bad addresses. Add a suite check that every string address input has a case for each spelling in that list.
2. `we:conformance-vectors/record-list.vectors.ts:65` — Add action-href to the absent case, plus stateless and incomplete-resolved cases with a matching faulty sample. As a gate: a suite check that each case for a 'wins over' input also sets the losing input.
3. `we:conformance-vectors/__tests__/record-list.vectors.test.ts:68` — Add an exported other-site case through actionLink that expects the origin in text. As a gate: run each RV-6 to RV-8 address case once per address input from one table.
4. `we:conformance-vectors/record-list.vectors.ts:50` — Add a markup case for action and action-of with the existing noElement key. As a gate: a check that each string input a suite sets has at least one case whose value holds markup.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8001@80513e2d1bdfa8d10efa944d986b00489ab1efb7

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
