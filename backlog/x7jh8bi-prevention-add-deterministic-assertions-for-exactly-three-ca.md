---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/alpha.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add deterministic assertions for exactly three calls on permanent failure and successful retirement after… (from plateauapp/plateau-app#414 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/alpha.test.mjs:520` — Add deterministic assertions for exactly three calls on permanent failure and successful retirement after two transient failures.
2. `we:scripts/alpha.test.mjs:500` — Extend the named test with a matching PR number and changed headRef, asserting destroy is true for both current and former owners.
3. `we:scripts/alpha.test.mjs:501` — Add a case beside the existing one: owner { branch: 'lane/a', pr: 12 } with closingPr(12, 'lane/renamed', true) must give destroy true, also where the lane stands in `former`. For the class: a planted-error check in CI over shouldDestroy and destroyGuard that fails when a condition can be tightened or loosened with all tests green.
4. `we:scripts/alpha.test.mjs:520` — Add a deterministic retirement test asserting exactly three API attempts on persistent failure and successful retirement when only the third attempt succeeds.
5. `we:scripts/alpha.test.mjs` — Add a deterministic assertion that persistent failure invokes the retirement status request exactly three times, plus a case succeeding on the third attempt.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#414@0c87d197bac29bb85ba05354d60c5805f7f6d353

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
