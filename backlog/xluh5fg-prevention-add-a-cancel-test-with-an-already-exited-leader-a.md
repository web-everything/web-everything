---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/codex-direct-task.mjs", "we:scripts/__tests__/codex-direct-task.test.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Add a cancel test with an already-exited leader and one with a detached descendant, asserting re-… (from web-everything/web-everything#7745 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/codex-direct-task.mjs:765` — Add a cancel test with an already-exited leader and one with a detached descendant, asserting re-raise latency is at most closeGraceMs.
2. `we:scripts/codex-direct-task.mjs:1040` — Treat a non-throwing, non-object return as a pass (`status ?? 0` when no error), or add a regression test that a bare non-throwing exec stub passes. A repo-wide run of suites importing codex-direct-task would also catch this.
3. `we:scripts/codex-direct-task.mjs:769` — Add the named cancellation regression test to the automated suite, explicitly arranging leader exit and an escaped descendant holding inherited pipes before cancellation.
4. `we:scripts/codex-direct-task.mjs:769` — Add a deterministic cancellation regression test with an escaped descendant retaining stdout/stderr, asserting termination within the configured grace allowance and preserving SIGTERM.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7745@0913280d78fb4a7e714d46f38761f3a36d60c560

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
