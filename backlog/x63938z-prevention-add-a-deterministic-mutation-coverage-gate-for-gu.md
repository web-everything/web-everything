---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/guard-bash.mjs", "we:scripts/__tests__/guard-bash.test.mjs"]
dateOpened: "2026-12-03"
tags: []
---

# Prevention — Add a deterministic mutation-coverage gate for guard-*.mjs changes, for example a Stryker run lim… (from web-everything/web-everything#7776 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/guard-bash.mjs:4644` — Add a deterministic mutation-coverage gate for guard-*.mjs changes, for example a Stryker run limited to the changed lines that fails when a surviving mutant sits on a commented guarantee. Short of that, add a review-lens rule: each code comment stating 'X is data / only Y counts' needs a test that turns red when its branch is removed.
2. `we:scripts/guard-bash.mjs:4416` — Make performance tests assert scaling rather than an absolute time: compare run time at sizes n and 4n and fail on a superlinear ratio. Alternatively, add a step-count probe that fails without the cache. Enforce this through the same mutation-coverage gate on guard-*.mjs.
3. `we:scripts/guard-bash.mjs:4416` — Replace the fixed-size budget with a scaling test: time decide() at n and 8n nested literal braces and assert the ratio stays near linear (for example under 16x). Alternatively, count isBraceExpansion calls through an injected counter and assert they are O(n).
4. `we:scripts/__tests__/guard-bash.test.mjs` — Add the named regression test and a deterministic mutation check that removes GraphQL ignored-text stripping and requires that test to fail.
5. `we:scripts/guard-bash.mjs` — Extend `REST creation uses the final explicit method` in we:scripts/__tests__/guard-bash.test.mjs with quoted dynamic methods followed by explicit GET and POST, asserting that the final method determines the decision.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7776@14c5de2bd66ea343586b96435222ae8e67ab0bec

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
