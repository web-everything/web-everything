---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-job.mjs", "we:scripts/merge-gate-check.mjs", "we:scripts/lib/review-red-team-on-skip.mjs", "we:scripts/lib/drain-queue-safety.mjs", "we:scripts/operations/__tests__/review-job.test.mjs", "we:scripts/__tests__/merge-gate-check.test.mjs", "we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs", "we:scripts/lib/__tests__/drain-queue-safety.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add the named tests and a deterministic mutation check that removes the ordinary-carry head compa… (from web-everything/web-everything#8293 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-job.mjs:1726` — Add the named tests and a deterministic mutation check that removes the ordinary-carry head comparison and formal-review hold check separately, requiring the corresponding test to fail.
2. `we:scripts/merge-gate-check.mjs:210` — Add a gate test in we:merge-gate-ci.test.mjs: [unreadable line, later clean result] must hold. More generally, run a mutation check on changed lines of we:scripts/merge-gate-check.mjs in CI, so an undefended guard term fails the build.
3. `we:scripts/operations/review-job.mjs:1726` — Add two rows to the `changes` table: a changes-requested review through `readCarryReviews`, and a moved `headSha`, each at reads 2 and 4. A changed-line mutation check for we:scripts/operations/review-job.mjs would catch the whole class.
4. `we:scripts/lib/review-red-team-on-skip.mjs:1522` — Add one test where the fresh thread names another source head and the carry must not post. The same changed-line mutation check would find it.
5. `we:scripts/lib/drain-queue-safety.mjs:1854` — File a card to let the service ask `redTeamResultBreak` for every result of the head, or to switch `mergeGate.redTeamInQueue` to `hold` once the version 3 count is long enough, with a shared thread table that both rules must answer.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8293@e3ec3696db9714959ae41c47aabfe345bf2d3bf7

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
