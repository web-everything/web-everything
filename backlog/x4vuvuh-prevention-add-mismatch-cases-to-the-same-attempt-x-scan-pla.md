---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/supersede-watch.mjs", "we:scripts/conveyor/__tests__/supersede-watch.test.mjs"]
dateOpened: "2026-12-21"
tags: []
---

# Prevention — Add mismatch cases to the same attempt x scan placement matrix (scans [{}, mismatch, {}, {}] reco… (from web-everything/web-everything#7902 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/supersede-watch.mjs:98` — Add mismatch cases to the same attempt x scan placement matrix (scans [{}, mismatch, {}, {}] recovers with 8 counts; [mismatch, {}, mismatch] blocks after retry), and file a mutation gate for changed lines in conveyor guard files so that a surviving mutant fails the check.
2. `we:scripts/conveyor/supersede-watch.mjs:238` — Add a case with scans [mismatch, {}, {}] and closedCount 2 asserting that the error does not contain 'after retry'; the same changed-line mutation gate for conveyor guard files would catch this class.
3. `we:scripts/conveyor/__tests__/supersede-watch.test.mjs:786` — Add a named case with scans [{}, mismatch, {}, {}] expecting an applied hold and 8 open count calls. For the class: a prep check that a rule quantified over several positions ('either scan') has a test row and a mutant for each position.
4. `we:scripts/conveyor/supersede-watch.mjs:284` — Add a test that throws a plain error containing a synthetic credential-shaped value and asserts the value is absent from `error`, in both the first-attempt and after-retry cases. For the class: a check:standards rule requiring a redaction test for each module that calls redactSpawnText on an outward-facing error.
5. `we:scripts/conveyor/__tests__/supersede-watch.test.mjs:786` — Add a deterministic parameterized regression test triggering count mismatch in each scan position and asserting two fresh scans and fresh membership after retry.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7902@2729da6f2de3233bd47764f745342bdfaf42af45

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
