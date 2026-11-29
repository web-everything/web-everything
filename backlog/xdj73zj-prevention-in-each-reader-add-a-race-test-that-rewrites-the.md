---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/drain-red-team-evidence.mjs", "we:scripts/lib/review-run-reap-job.mjs", "we:scripts/lib/run-abandoned.mjs", "we:scripts/lib/reap-dead-review-runs.mjs", "we:scripts/lib/__tests__/review-run-dead-pending-judge.test.mjs", "we:scripts/lib/__tests__/drain-red-team-evidence.test.mjs", "we:scripts/lib/__tests__/review-run-reap-job.test.mjs", "we:scripts/lib/__tests__/run-abandoned.test.mjs", "we:scripts/lib/__tests__/reap-dead-review-runs.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — In each reader, add a race test that rewrites the record inside the stat or tombstone-read hook a… (from web-everything/web-everything#7629 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:scripts/lib/drain-red-team-evidence.mjs:374` — In each reader, add a race test that rewrites the record inside the stat or tombstone-read hook after the tombstone validates, and expects a hold. Review-lens rule: every re-stat guard needs a test that injects a write immediately before it.
2. `we:scripts/lib/review-run-reap-job.mjs:60` — A test where `store.list()` returns a non-empty `corrupt` array and ensure throws `/repair job store/` without calling create.
3. `we:scripts/lib/review-run-reap-job.mjs:96` — Add `job-refuses-nonexistent-reviewRunsDir` (missing path and a regular file) that expects outcome `error` and that `reap` is not called.
4. `we:scripts/lib/run-abandoned.mjs:109` — A direct unit test: `reaperReviewShape` on a record with a duplicate effect key returns false. Review-lens rule: every clause of a release predicate needs a test that fails when that clause alone is removed.
5. `we:scripts/lib/reap-dead-review-runs.mjs:116` — Test a malformed findings value (`null`, `[]`, a string) and expect `kept['malformed-findings']` with no tombstone. A check rule could require every `keep('<reason>')` literal to appear in a test.
6. `we:scripts/lib/__tests__/review-run-dead-pending-judge.test.mjs:330` — Route all listings through `io.readdir`, or spy on `fs.readdirSync`. Review-lens rule: listing-count assertions must cover every readdir path.
7. `we:scripts/lib/__tests__/review-run-dead-pending-judge.test.mjs:290` — A deterministic check that every backtick-quoted test name in a prep's Acceptance section exists in the named test file.
8. `we:scripts/lib/__tests__/review-run-dead-pending-judge.test.mjs:63` — Add a review-lens rule, or a lint on test names: any test whose name contains a threshold value (e.g. '59min', '1h') must set that threshold explicitly instead of inheriting the default. Cheapest fix now: pass tool: { abandonAfterHours: 1 } to kept-young-at-59min.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 9 → #5473, finding 12 → #5473, finding 14 → #5473, finding 10 → #5590, finding 13 → #5590, finding 11 → #6964.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7629@830e17ef81e280b78f99e7566dfdc2de78565290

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
