---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/cli-adapter.test.mjs", "we:scripts/lib/drain-red-team-evidence.mjs", "we:scripts/lib/__tests__/drain-red-team-evidence.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a deterministic fake-timer test named 'a timed-out tool juror with parseable accept output re… (from web-everything/web-everything#7940 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/cli-adapter.test.mjs:168` — Add a deterministic fake-timer test named 'a timed-out tool juror with parseable accept output remains verdictless' that emits valid accept output before termination and asserts the resulting review has no verdict.
2. `we:scripts/lib/drain-red-team-evidence.mjs:413` — Add a test that resolves the loop limit with a raised WE_REVIEW_JOB_TIMEOUT_MS and asserts the abandon horizon is not below it, or refuse overrides above the horizon in resolveLoopTimeoutMs.
3. `we:scripts/operations/__tests__/cli-adapter.test.mjs:168` — Add a deterministic parameterized timeout test covering absent, partial, and fully parseable acceptance output, asserting that the stored and classified verdict remains null.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7940@3b08a5d9eb1ad9b8592698014bcd227ce4a75288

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
