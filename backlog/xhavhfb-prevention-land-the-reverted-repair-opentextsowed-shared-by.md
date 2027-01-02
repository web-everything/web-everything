---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/open-texts.mjs", "we:tools/live-adapters/send.mjs", "we:scripts/live-open-ids.test.mjs", "we:tools/live-adapters/__tests__/open-texts.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Land the reverted repair (openTextsOwed, shared by sender and tests) as its own change, with a generated… (from plateauapp/plateau-app#458 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/open-texts.mjs:700` — Land the reverted repair (openTextsOwed, shared by sender and tests) as its own change, with a generated test over pairs of readings with reworded lines: every list field where a text went and a newly worded held text stands must be owed.
2. `we:tools/live-adapters/open-texts.mjs:560` — File a card: a list of the known step codes that may stand in front of a number, any other front going as a mark, with a generated test over made-up fronts.
3. `we:tools/live-adapters/send.mjs:1081` — Add a case where the failed reading comes directly after the tying one, before any try. A mutation run over changed lines would find this class.
4. `we:scripts/live-open-ids.test.mjs:469` — Use ['314', '27'] to ['27', '41'] in this row, and see each row of a table red by itself.
5. `we:tools/live-adapters/send.mjs:1808` — Drop the condition, or add a test in we:live-open-send.test.mjs where the first delivery after a start is refused and the kind must still be owed.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#458@b0af37634eb525aff2dd119a06fd8b100d0c73dd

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
