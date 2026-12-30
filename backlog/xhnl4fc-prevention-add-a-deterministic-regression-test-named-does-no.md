---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-loop-cli.mjs", "we:scripts/lib/follow-up-outbox.mjs", "we:scripts/operations/__tests__/review-loop-cli.test.mjs", "we:scripts/lib/__tests__/follow-up-outbox.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic regression test named 'does not retry a destination exhausted by an earlier m… (from web-everything/web-everything#8206 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-loop-cli.mjs:811` — Add a deterministic regression test named 'does not retry a destination exhausted by an earlier move in the same start', asserting zero filing calls and no increase beyond the retry cap.
2. `we:scripts/lib/follow-up-outbox.mjs:29` — Add a deterministic test named 'prunes at most 50 receipt folders and resumes on the next start', using more than 50 expired folders and asserting exactly which receipts remain after each invocation.
3. `we:scripts/operations/review-loop-cli.mjs:1360` — Run the test 'a queued card whose job is not at work is no card to accept on' with the setting both on and off (it.each), and move the job check above the early return.
4. `we:scripts/operations/review-loop-cli.mjs:1371` — Add a named test with two queued parts, one job at work or finished with its card and the other dead, that expects no accept label. It fails under e6 and e7.
5. `we:scripts/lib/follow-up-outbox.mjs:104` — In the test for a filing running more than six hours, have the job call `adopt` with its token before the clock moves, or assert that `claim.at` is unchanged after `adopt`.
6. `we:scripts/operations/review-loop-cli.mjs:832` — Add a named loop test with one unreadable record and one receipt aged 100 days, and assert that the receipt is still there after the start.
7. `we:scripts/lib/follow-up-outbox.mjs:202` — Add a test with 51 or more aged folders that expects 50 handled in the first start and the rest in the next, and one with a linked folder whose old file must survive.
8. `we:scripts/operations/review-loop-cli.mjs:753` — Store the mark with the claim's token (or on the claim itself) and add a test in which a second claim hangs and is reported again.
9. `we:scripts/lib/follow-up-outbox.mjs:29` — Add a named test, 'pruning visits at most 50 folders and continues on the next start', in we:scripts/operations/__tests__/follow-up-outbox.test.mjs. Use more than 50 eligible folders and assert the exact folders processed across successive starts; include it in the normal test gate.
10. `we:scripts/lib/follow-up-outbox.mjs:25` — Add a deterministic regression test with more than 50 eligible folders that measures inspection counts and verifies continuation across starts.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8206@645f4f09a9b022b6494288ffeaba2d2b576b2acc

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
