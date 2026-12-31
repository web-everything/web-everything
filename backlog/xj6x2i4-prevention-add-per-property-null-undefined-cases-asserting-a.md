---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/data-state.vectors.ts", "we:conformance-vectors/__tests__/data-state.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add per-property null/undefined cases asserting attribute absence, with a deterministic mutation… (from web-everything/web-everything#8263 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/data-state.vectors.ts:1065` — Add per-property null/undefined cases asserting attribute absence, with a deterministic mutation gate that independently disables each removal and requires its named test to fail.
2. `we:conformance-vectors/data-state.vectors.ts:1073` — Add a check to we:data-state.vectors.test.ts that every state that reads the counts (`part`, `whole`, `unsettled`) has a case for each kind of unreadable count (not a number, not whole, negative, empty). The first step is a case `unsettled-with-an-empty-count` with its own faulty sample.
3. `we:conformance-vectors/data-state.vectors.ts:1061` — Add a deterministic parameterized test that clears one property at a time, leaves the other populated, and asserts that the targeted attribute is absent.
4. `we:conformance-vectors/data-state.vectors.ts:1064` — Add parameterized conformance cases for each count property and nullish value, asserting the targeted attribute is absent and the other count remains unchanged; include a fault sample that clears both attributes.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8263@f3351fc2e8763c91f1489f190ddf14b722bf996a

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
