---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/flow/index.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#431 (head c4923f20a)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#431 (reviewed head `c4923f20a7d2a27d86590d1100af13fb24852171`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/flow/index.ts:53` — (failing-input, degraded) Missing throughput still becomes zero throughput in the Flow headline.
   - Scenario: Supply a Flow record with measure='wip', outcome='value', params={}, value=19, x-phase='review', and x-limit=true, omitting x-perDay and x-clearDays—the same omissions exercised by the added regression test. The headline reads 'Review holds work back: 19 items waiting, and none are getting through'. Now consumes this headline, so it still reports stopped work while the repaired card reports unknown throughput. The headline should also say throughput is unknown.
   - Class: live-reproduced (basis: Dependency-free execution of the checked-out headlines method, with selector and formatting helpers supplied in memory, reproduced the quoted output. Source inspection confirms Now consumes these headlines. The new regression test checks only the views and misses this path.)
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
