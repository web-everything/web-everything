---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/follow-up-outbox.mjs", "we:scripts/operations/review-loop-cli.mjs", "we:scripts/lib/__tests__/follow-up-outbox.test.mjs", "we:scripts/operations/__tests__/review-loop-cli.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add the named deterministic test in we:scripts/operations/__tests__/follow-up-outbox.test.mjs wit… (from web-everything/web-everything#8206 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/follow-up-outbox.mjs:28` — Add the named deterministic test in we:scripts/operations/__tests__/follow-up-outbox.test.mjs with 51 old receipt folders containing retained notes files: assert exactly 50 receipts disappear on the first sweep and the remaining receipt disappears on the second. Keeping folders present ensures deleting processed folders cannot accidentally satisfy the cursor assertion.
2. `we:scripts/operations/review-loop-cli.mjs:1373` — Add a named case to we:follow-up-outbox.test.mjs: two parts, the first job ends through `carded`, the second is dead, and the accept label must not be applied. For the class: a mutation gate on changed lines of the accept-hold function that fails when a changed condition can be neutralised with all tests green.
3. `we:scripts/operations/review-loop-cli.mjs:834` — Add a named case: an unreadable record plus an aged receipt, one start of the loop, and the receipt is still there. For the class: a mutation gate on early-return guards that precede a deletion call.
4. `we:scripts/lib/follow-up-outbox.mjs:202` — Add three short cases to we:follow-up-outbox.test.mjs: 51 or more aged folders need two starts; a symlinked folder of hash form is left alone; a `keep` that throws makes the filing report an error. For the class: a check that every exported `*_PER_START` limit is referenced by a test file.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8206@cf30e5897d7afea6cb2cd1c30fb01c20c4cab756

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
