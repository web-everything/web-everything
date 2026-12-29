---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs", "we:scripts/lib/claude-limit-hold.mjs", "we:scripts/operations/cli-adapter.mjs", "we:scripts/lib/__tests__/claude-limit-hold.test.mjs", "we:scripts/operations/__tests__/cli-adapter.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add deterministic assertions for exactly 200 retained heads and for retaining an older head touch… (from web-everything/web-everything#8167 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs:627` — Add deterministic assertions for exactly 200 retained heads and for retaining an older head touched immediately before overflow.
2. `we:scripts/lib/claude-limit-hold.mjs:178` — Add a deterministic interleaving test that replaces the expired hold before the locked update and asserts that the replacement hold and its heads remain intact.
3. `we:scripts/lib/claude-limit-hold.mjs:178` — Add a test in we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs that writes a newer hold from the injected now() between the look and the lock, then asserts that the newer hold is still stored. For the class: a check that every read-then-locked-update helper in the hold store has an interleaving test.
4. `we:scripts/operations/cli-adapter.mjs:1291` — In the test 'a try that ends in %s is one call, and no other seat starts', also assert out.stopped per case: waiting-provider, thrown error, juror-timeout. For the class: a mutation check on new early-return branches in driveRun.
5. `we:scripts/lib/claude-limit-hold.mjs:213` — Extend 'keeps a fixed number of heads, the latest ones': touch head 1 again before going over the bound, then assert that it stays and head 2 is dropped.
6. `we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs` — Add the named retention-order regression test to the required test suite.
7. `we:scripts/lib/claude-limit-hold.mjs:174` — Add a deterministic intervening-write test to the required test suite.
8. `we:scripts/operations/cli-adapter.mjs` — Add a deterministic parameterized test covering quota and non-quota failures and asserting their saved diagnostic text.
9. `we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs` — Make the named test assert the independent contractual bound of 200 after inserting more than 200 heads.
10. `we:scripts/lib/claude-limit-hold.mjs` — Add a deterministic interleaving test that replaces the expired hold before the locked update and asserts the replacement hold and heads remain intact.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8167@b726f219076d471ac15a6ba23263db0f0984d13e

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
