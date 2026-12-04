---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reconcile-core.mjs", "we:scripts/conveyor/exit-ruling-mark.mjs", "we:scripts/conveyor/__tests__/reconcile-core.test.mjs", "we:scripts/conveyor/__tests__/exit-ruling-mark.test.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Prevention — Add a planner-level test (R9 variant) for an unreadable marker followed by a readable lift: expec… (from web-everything/web-everything#7784 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/reconcile-core.mjs:4316` — Add a planner-level test (R9 variant) for an unreadable marker followed by a readable lift: expect no exit-ruling-mark-ignored note, or a note whose text does not claim a hold. Fix by emitting ignored notes only when hold?.unreadable and the ignored index equals the newest marker's index. More generally, add a review lens: every note whose text states a hold must be emitted from the same computed hold object, not from a parallel diagnostic list.
2. `we:scripts/conveyor/reconcile-core.mjs:722` — Add a negative case to the existing countFindings tests, asserting that a stranger-authored comment starting with EXIT_RULING_MARKER is still counted as a finding. More durably, add a check:standards rule that every BOOKKEEPING skip in countFindings that names an author predicate has a matching untrusted-author test, extending the marker-authorship test the way we:check-standards-marker-authorship.test.mjs already does.
3. `we:scripts/conveyor/reconcile-core.mjs:1595` — Change the R13 converted-advisory fixture to an unquoted live-head stamp under CONVERTED_ADVISORY_NOTE_MARKER, so that only this guard rejects it. Pair it with a review lens: every 'does not lift' fixture must fail only by its named guard, confirmed by mutation.
4. `we:scripts/conveyor/exit-ruling-mark.mjs:60` — Add literal JSON fixtures for ordinary and escaped duplicate keys, with a mutation gate requiring the named test to fail when the wire-key count guard is removed.
5. `we:scripts/conveyor/exit-ruling-mark.mjs:61` — Add a parameterized regression test using raw JSON with literal and escaped duplicate keys, asserting ambiguous-keys and a hold on both rounds.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7784@085eb5f6601d5292eedde38ce496dfd2099eae40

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
