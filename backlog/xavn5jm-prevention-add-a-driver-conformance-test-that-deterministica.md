---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/plain-parts-harness-contract.md", "we:conformance-vectors/disclosure.vectors.ts", "we:conformance-vectors/__tests__/disclosure.vectors.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a driver conformance test that deterministically checks the page language before rendering. (from web-everything/web-everything#7958 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/plain-parts-harness-contract.md:17` — Add a driver conformance test that deterministically checks the page language before rendering.
2. `we:conformance-vectors/plain-parts-harness-contract.md:44` — Add a deterministic driver conformance test covering explanatory text with and without the supplied value.
3. `we:conformance-vectors/plain-parts-harness-contract.md:74` — Add a deterministic browser driver test with an ignored ancestor and a role-bearing child.
4. `we:conformance-vectors/disclosure.vectors.ts:46` — Add a deterministic test in conformance-vectors/__tests__ that pairs each plain-parts vector with one recorded passing observation and one failing observation, and judges both with the vector's matchers. Fail the test when a vector has no failing sample.
5. `we:conformance-vectors/disclosure.vectors.ts:83` — Add a vector with markup in `count` that expects `missing: 'unreadable'` and `noElement: ['img']`. Also add a suite test that requires a markup case for every attribute a rule allows a part to echo.
6. `we:conformance-vectors/plain-parts-harness-contract.md:46` — Add a named driver-contract regression test for an unreadable-value explanation without the original value, and require it in the conformance test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7958@4fc95e499512f588fbe99aff9dc01fb1bb9e3aee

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
