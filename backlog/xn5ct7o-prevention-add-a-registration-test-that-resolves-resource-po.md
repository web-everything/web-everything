---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/operation-bindings.mjs", "we:scripts/operations/__tests__/resource-pool.test.mjs", "we:scripts/operations/__tests__/operation-bindings.test.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Prevention — Add a registration test that resolves resource-pool with no options and asserts resolved.finish r… (from web-everything/web-everything#7837 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/operation-bindings.mjs:577` — Add a registration test that resolves `resource-pool` with no options and asserts `resolved.finish` reaches the real `appendShadowRows`. For example, run the CLI finish against a temp coord set through the env the coordination-root resolver reads, then assert `pool-shadow.jsonl` holds the rows. More generally, add a review lens or check:standards rule: when a binding factory defaults an injected sink, at least one test must resolve it without injection.
2. `we:scripts/operations/__tests__/resource-pool.test.mjs:240` — Add a deterministic assertion on the declaration's effect steps and a named test showing that a conflicting shadow decision leaves the legacy admission result unchanged.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7837@34b17a622b43a7e897c6bdae11a4d80e164acb57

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
