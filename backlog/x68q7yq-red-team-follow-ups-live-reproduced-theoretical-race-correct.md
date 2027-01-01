---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/adapters/context-starts.mjs", "we:tools/live-adapters/adapters/context.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, theoretical-race, correctness-in-normal-use] from plateauapp/plateau-app#449 (head a26fa9862)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#449 (reviewed head `a26fa9862a0f4e07383ae6a100e74e97464080e7`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/adapters/context-starts.mjs:33` — (edge-case, degraded) Updated usage for the same reply leaves fresh-start costs stale
   - Scenario: Supply reply a with 100000 cache-creation tokens, then reply b ten minutes later with 1000 cache-creation tokens, followed by another record for b with a different UUID and corrected usage of 100000. All cache-read counts are zero. The session correctly reports 100000 input tokens, but the fresh start retains tokensAfter=1000 and x-freshStartsAnew=1000. Later usage records should update the existing fresh start and its cost without counting another start.
   - Class: live-reproduced (basis: Reproduced through exported read() using an in-memory transcript/library stub. Existing repository tests also establish that repeated records for one reply can update usage.)
   - Also class: theoretical-race
   - Claude's re-check: demonstrated break
2. `we:tools/live-adapters/adapters/context.mjs:455` — (failing-input, degraded) Shortened display labels merge distinct tools in the new name breakdown
   - Scenario: Supply calls to mcp__billing__list_customer_subscription_payment_transactions and mcp__billing__list_customer_subscription_payment_invoices, each followed by a 4000-character result. The calls breakdown emits one name, list_customer_subscription_payment..., with count=2; results likewise merge into one 2000-token name. Both operation names fit the 60-character limit. Their complete names should remain distinct, preserving attribution instead of using shortened display labels as aggregation keys.
   - Class: live-reproduced (basis: Reproduced through exported read() using an in-memory transcript/library stub; both calls and results collapse into one names entry.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break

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
