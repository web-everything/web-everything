---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/actions-policy-watch.mjs", "we:scripts/conveyor/__tests__/actions-policy-watch.test.mjs"]
dateOpened: "2026-12-12"
tags: []
---

# Prevention — Add a T3 row rsschannelitemguidx/guidtitleallow-policy/title/item/rss expecting feed unknown. For… (from web-everything/web-everything#7832 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/actions-policy-watch.mjs:9` — Add a T3 row `<rss><channel><item><guid>x</guid><title>allow-policy</title></item></rss>` expecting feed unknown. For the class, use a review lens that maps each clause of a contract comment to a test that goes red when that clause is broken.
2. `we:scripts/conveyor/actions-policy-watch.mjs:4` — Add a named test covering the policy/feed status combinations and asserting aggregate health in the existing test gate.
3. `we:scripts/conveyor/actions-policy-watch.mjs:8` — Map these guarantees to existing named tests or add the three classification cases to the existing test gate.
4. `we:scripts/conveyor/actions-policy-watch.mjs:16` — Add a named test whose request spies reject mutating methods or arguments, and run it in the existing test gate.
5. `we:scripts/conveyor/actions-policy-watch.mjs:4` — Add a machine-checked contract-to-test manifest requiring every declared guarantee to reference an existing named test, and supply the missing behavioral assertions where needed.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7832@4be06565cf58b769dc8d1ff03d4585e5401d4eab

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
