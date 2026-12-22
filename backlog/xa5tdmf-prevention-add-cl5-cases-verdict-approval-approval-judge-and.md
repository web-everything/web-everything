---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/verdict-ledger.mjs", "we:scripts/lib/__tests__/verdict-ledger-clearance.test.mjs", "we:scripts/lib/__tests__/verdict-ledger.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Add CL5 cases [verdict, approval({approval:'judge'})] and [verdict, approval({approval:'clear-ope… (from web-everything/web-everything#7914 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/verdict-ledger.mjs:929` — Add CL5 cases `[verdict, approval({approval:'judge'})]` and `[verdict, approval({approval:'clear-operator'})]`, each expecting an empty set. For the class, require one negative case per conjunct of a proof or authorization predicate, checked by a mutation run over that function.
2. `we:scripts/lib/verdict-ledger.mjs:910` — Call checkLedgerAppendRows once in verdictWritePlan, in place of the bare serializeLedgerEvent validation, so every store inherits the rule. Add a CL7 case with a registered plugged store that asserts refusal and zero append calls. Also add a forged clear-human row to the store conformance suite.
3. `we:scripts/lib/__tests__/verdict-ledger-clearance.test.mjs` — Extend CL7(e) with deterministic before-and-after outbox assertions for both absent and existing outbox state, and run it in the test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7914@35f9dbad041da6a64b79ca3207c006e58254cea5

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
