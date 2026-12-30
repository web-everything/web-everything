---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/record-table.fixture.ts", "we:conformance-vectors/record-lanes-harness-contract.md"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic harness test with a stateful target that refuses the first press and follows… (from web-everything/web-everything#8195 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/record-table.fixture.ts:582` — Add a deterministic harness test with a stateful target that refuses the first press and follows the second; assert the same instance receives both presses and the result records the refused navigation. Require that test to fail when the second press is removed or the target is recreated between presses.
2. `we:conformance-vectors/__tests__/record-table.fixture.ts:582` — Model presses in the fixture: a function from press number to opened addresses, run through the separate-run and one-page sequences, with an assertion that the separate runs alone miss the later-press sample. Add a suite gate that fails when two samples give identical output for every case unless they are listed as deliberate aliases.
3. `we:conformance-vectors/record-lanes-harness-contract.md:200` — Extend the 'every rule has a line under rules and cases' test: map each refusal key such as `refusedSaid` to its rule, and require every case that observes the key to be named (or matched by a wildcard) in that rule's row. Adding a case then forces an edit of the row, including its 'no case' text.
4. `we:conformance-vectors/__tests__/record-table.fixture.ts:582` — Add a deterministic driver test named refused-link-is-pressed-again-on-the-same-page, using a stateful fixture that refuses the first press and records navigation on the second; assert that the driver reports the navigation, and verify that removing its repeated-press step makes this test fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8195@daa88d4343dd30ad09056d56b99e17871d418a7c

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
