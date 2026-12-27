---
kind: story
size: 2
status: open
scope: ["we:tests/interaction/router-example.spec.ts"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8113 (head 07eea00f9)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8113 (reviewed head `07eea00f9ef8515a04283ae370bfe1f795b5a57e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tests/interaction/router-example.spec.ts:3344` — (edge-case, degraded) The currententrychange test rejects valid adapters with inARow=1.
   - Scenario: Use an adapter declaring inARow=1 with a router enforcing that limit. The currententrychange listener moves the view during the pending visit, consuming its permitted restart. The test then calls clearPrefetched(), requiring a second restart, and waits for another running loader. A conforming router instead reports the limit and refuses the visit. The test should account for the declared limit.
   - Class: correctness-in-normal-use (basis: The adapter validator explicitly accepts 1. An in-memory probe of the sample state machine configured with that limit observed count 1 after movement, then count 2, refusal, and zero running loaders after clearPrefetched(). Full Playwright execution was unavailable because dependencies are absent.)
   - Also class: coverage-or-style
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
