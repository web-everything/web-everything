---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/read-source.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#360 (head acba33a38)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#360 (reviewed head `acba33a389a496f5ec08169845f4738a00ed1092`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/read-source.mjs:110` — (failing-input, degraded) Cleared titles disappear for step IDs accepted by the plan adapter.
   - Scenario: Use an admitted step with id DEMO:1, acceptance entry 'Plain title: Show the basket total', readable security marks without a veto, and a matching clear entry. The plan adapter emits the cleared title and its fingerprint, but readSource drops the fingerprint because isStepId rejects colons. The sender's onlyListed check consequently removes the title despite valid clearance and hosted.titles enabled. Fingerprint transport should support the same IDs as the plan adapter and clearance list.
   - Class: live-reproduced (basis: A read-only Node probe using in-memory filesystem fixtures executed the actual plan adapter and readSource. Both DEMO-1 and DEMO:1 produced cleared titles and adapter fingerprints; only DEMO-1 retained its transported fingerprint. The sender requires that transported fingerprint to match the clearance entry.)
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
