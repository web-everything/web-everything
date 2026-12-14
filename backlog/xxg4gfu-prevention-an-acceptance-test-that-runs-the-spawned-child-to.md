---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-job.mjs", "we:scripts/operations/__tests__/review-seat-timeout-escalation.test.mjs", "we:scripts/operations/__tests__/review-job.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Prevention — An acceptance test that runs the spawned child to each pre-juror exit and then asserts whether th… (from web-everything/web-everything#7857 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-job.mjs:2085` — An acceptance test that runs the spawned child to each pre-juror exit and then asserts whether the next dispatch still escalates; then either consume in the child at juror start or correct the note.
2. `we:scripts/operations/review-job.mjs:2018` — Fault-injection tests through the default IO that assert the operator log as well as the unchanged argv; pass the read state through as readEscalation does.
3. `we:scripts/operations/review-job.mjs:1973` — Use an oversize fixture that is otherwise valid JSON (a valid record padded past 65536 bytes) and assert that escalation is refused and readSync is not called.
4. `we:scripts/operations/review-job.mjs:2082` — Table-driven test that flips leaseHeld or liveHead after each injected read or write and asserts no spawn and no unintended consumption.
5. `we:scripts/operations/review-job.mjs:2123` — Add a spawnJob-returns-undefined case and a reviewModel: 7 row to the T6 table.
6. `we:scripts/operations/__tests__/review-seat-timeout-escalation.test.mjs` — Add a deterministic readSync spy test that gates the maximum requested length and offset, including the oversized-file rejection path.
7. `we:scripts/operations/review-job.mjs:1975` — Add a deterministic test in we:scripts/operations/__tests__/review-seat-timeout-escalation.test.mjs that asserts readSync's offset, length, and position, including simulated growth after fstat.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7857@91850ffcc882c2ff3c563838aa5db379754f9fea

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
