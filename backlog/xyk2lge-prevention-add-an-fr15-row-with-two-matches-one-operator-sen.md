---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Prevention — Add an FR15 row with two matches, one operator-send-back and one ladder match, at a stale head, a… (from web-everything/web-everything#7883 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:155` — Add an FR15 row with two matches, one operator-send-back and one ladder match, at a stale head, and assert it is held. For the class, run a mutation gate over the push-hold predicates that swaps some/every and requires a named test to redden.
2. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:150` — Add a contract test: build a row with the real reconcile-core planner from a PR fixture that has an unaddressed operator send-back, then pass that row to pendingExemptRoute and assert it is exempt (and held when the PR head moves). That ties the producer's row shape to the consumer's required fields.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7883@971ea3a2597b3f2e078d5f9f1534c89e84d99f83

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
