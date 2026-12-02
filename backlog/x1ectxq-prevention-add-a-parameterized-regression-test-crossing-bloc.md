---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/__tests__/mq-failure-reconcile-intake.test.mjs", "we:scripts/lib/drain-mq-failure-recovery-io.mjs", "we:scripts/lib/__tests__/drain-mq-failure-recovery-io.test.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# Prevention — Add a parameterized regression test crossing blocked live state with incomplete evidence and dura… (from web-everything/web-everything#7672 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/__tests__/mq-failure-reconcile-intake.test.mjs:434` — Add a parameterized regression test crossing blocked live state with incomplete evidence and durable fallback, and run it in the existing test gate.
2. `we:scripts/lib/drain-mq-failure-recovery-io.mjs:143` — Parametrize 'blocking label added during authorization prevents the comment' over the full blocking-label set (`review:human`, `red-team:blocked`, `red-team:pending`), the same way the intake live-read tests already do. Also add a review lens: an OR'd guard predicate needs one test case per disjunct.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7672@d82a164c6c9b116dbd58ca2956b537cc20ee0168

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
