---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-red-team-on-skip.mjs", "we:scripts/lib/review-red-team-policy.mjs", "we:docs/agent/testing/red-team-owed-trusted-accept.md", "we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs", "we:scripts/lib/__tests__/review-red-team-policy.test.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Add a planner/job parity test: for each job refusal fixture in 'failed trusted-accept retry still… (from web-everything/web-everything#7744 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-red-team-on-skip.mjs:748` — Add a planner/job parity test: for each job refusal fixture in 'failed trusted-accept retry still refuses %s', also feed the same live evidence to planRedTeamOnSkip and assert it skips. Or have the planner call trustedAcceptOwesRedTeam on rawPr before dispatching a retry whose owed status comes only from the saved trustedAcceptHead flag.
2. `we:scripts/lib/review-red-team-policy.mjs:43` — Add a regression that passes a flagged `changes` payload to runRedTeam with no redTeamAdmission and asserts not-owed with no provider call. Alternatively, have runRedTeam require an admission whenever trustedAcceptHead is present. A review lens could also flag any new field honoured by redTeamOwedFor without an entry-point refusal test.
3. `we:docs/agent/testing/red-team-owed-trusted-accept.md:16` — Add the out-of-order regression to the deterministic test suite and verify that removing timestamp-based rejection makes that named test fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7744@ac099989c42e619370315b400fbd098a6822b8fd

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
