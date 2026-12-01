---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/dispatch-lane-io.mjs", "we:scripts/operations/__tests__/dispatch-provider-pr-guard.test.mjs", "we:scripts/operations/__tests__/dispatch-lane-io.test.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Add a case to we:scripts/operations/__tests__/dispatch-provider-pr-guard.test.mjs: { pr, reason:… (from web-everything/web-everything#7747 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/dispatch-lane-io.mjs:1998` — Add a case to we:scripts/operations/__tests__/dispatch-provider-pr-guard.test.mjs: `{ pr, reason: 'main-red' }` with a closed reader must refuse with 'pr-not-open' and call readLivePr once. More generally, adopt a review-lens rule that every exemption clause in an admission guard needs a test showing what lies just outside the exemption is still refused.
2. `we:scripts/operations/__tests__/dispatch-provider-pr-guard.test.mjs` — Add a parameterized regression test crossing main-red with absent, open, closed, and malformed PRs; require it in the automated test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7747@a5b136afe35fad1f256fb0ab009405b2c4c956a7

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
