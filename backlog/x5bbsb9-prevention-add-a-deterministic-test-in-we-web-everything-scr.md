---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/follow-up-outbox.mjs", "we:scripts/operations/review-loop-cli.mjs", "we:scripts/lib/__tests__/follow-up-outbox.test.mjs", "we:scripts/operations/__tests__/review-loop-cli.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic test in we:web-everything/scripts/operations/__tests__/follow-up-outbox.test.… (from web-everything/web-everything#8206 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/follow-up-outbox.mjs:29` — Add a deterministic test in we:web-everything/scripts/operations/__tests__/follow-up-outbox.test.mjs with more than 50 eligible folders; assert the exact folders processed on successive calls, including cursor wraparound, and run it in the standard test gate.
2. `we:scripts/operations/review-loop-cli.mjs:494` — Add a named test where the job dies between hand-over and accept. As a deterministic gate, run a mutation check on changed boolean guards in we:scripts/operations/review-loop-cli.mjs that drops each && operand and requires a red test.
3. `we:scripts/operations/review-loop-cli.mjs:1374` — Add named tests for several parts with one dead job, and for a kept card receipt from a different claim. The same operand-dropping mutation check on changed guards would catch this class.
4. `we:scripts/operations/review-loop-cli.mjs:835` — Add named loop-level tests: an old receipt stays while a record names its run, and stays while a record is unreadable. The operand/statement mutation check on changed guards would catch it mechanically.
5. `we:scripts/lib/follow-up-outbox.mjs:202` — Add named tests with more than 50 folders over two starts and with a linked folder. A lint that requires each exported *_PER_START or *_MAX constant to be named in a test would catch the class.
6. `we:scripts/operations/review-loop-cli.mjs:735` — Add tests that inject a throwing thread read with several records and a throwing `keep`. The same mutation check on changed statements would flag both.
7. `we:scripts/operations/review-loop-cli.mjs` — Add a deterministic recovery test containing an unreadable record and an otherwise prune-eligible receipt, asserting preservation after the recovery pass.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8206@ecc28ec04aba5f80a3b5c8b77d159f5d55f2033e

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
