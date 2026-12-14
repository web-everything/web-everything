---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/gh-throttle.mjs", "we:scripts/lib/__tests__/gh-throttle.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Prevention — In REL-GHTHROTTLE.S2, add a named test that a valid but unwritable ledger sends no mutation (exec… (from web-everything/web-everything#7850 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/gh-throttle.mjs:1666` — In REL-GHTHROTTLE.S2, add a named test that a valid but unwritable ledger sends no mutation (exec called 0 times), and make write admission deny when the charge cannot be persisted.
2. `we:scripts/lib/__tests__/gh-throttle.test.mjs:984` — Add one T1 case that sets `writeBudgetPerMin` to something other than 1 (e.g. 5) and asserts `spent: 5` and no exec. As a review lens: when an assertion's expected value equals a fixture parameter, at least one case must vary that parameter.
3. `we:scripts/lib/gh-throttle.mjs:1665` — Write ledger updates through `writeGhPointsAtomic` and treat a failed charge write as throttled, then add a test with a 0444 ledger file holding valid state that asserts exec is not called. More generally, a check:standards rule could flag plain writeFileSync calls on ledger or state paths inside we:scripts/lib/gh-throttle.mjs gate functions.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7850@fca4b45717dbad3771ef4d7dabc3f9eeee2aa117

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
