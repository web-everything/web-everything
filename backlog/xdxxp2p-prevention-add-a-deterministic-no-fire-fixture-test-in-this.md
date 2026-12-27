---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/tree-kill-unverified.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add a deterministic no-fire fixture test in this test file and run it in CI, asserting the deadli… (from web-everything/web-everything#8131 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/tree-kill-unverified.test.mjs:196` — Add a deterministic no-fire fixture test in this test file and run it in CI, asserting the deadline and diagnostic; removing the timeout rejection should make that named test fail.
2. `we:scripts/lib/__tests__/tree-kill-unverified.test.mjs:195` — Add deterministic tests in we:scripts/lib/__tests__/tree-kill-unverified.test.mjs, proposed names 'waits for delayed watchdog fired message' and 'fails when watchdog never fires', asserting successful completion after delayed delivery and the bounded timeout error respectively.
3. `we:scripts/lib/__tests__/tree-kill-unverified.test.mjs:194` — Add a deterministic delayed-delivery regression test to the automated suite that fails when the keep-alive timer is removed.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8131@e94936bcdb8ab7568a6449e398453415128addca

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
