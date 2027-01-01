---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/data-state.vectors.test.ts", "we:conformance-vectors/__tests__/data-state.fixture.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add deterministic invocation-count tests to the required suite so bypassing either cache fails a… (from web-everything/web-everything#8334 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/data-state.vectors.test.ts:15` — Add deterministic invocation-count tests to the required suite so bypassing either cache fails a named test; this guard remains a future backlog item.
2. `we:conformance-vectors/__tests__/data-state.fixture.ts:320` — Add one test that counts the calls: spy on Date.parse for a case that reads the same text many times, and count the runVector calls per sample in resultsOf. A time limit for this test file in the suite would catch the whole class.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8334@ff9e428cac9b27452c844b66915b533c8d04809d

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
