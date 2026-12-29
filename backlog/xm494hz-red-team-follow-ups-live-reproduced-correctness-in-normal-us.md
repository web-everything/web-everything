---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/fix-run.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8162 (head 96e155629)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8162 (reviewed head `96e155629b418c1c6f4effabd30fc5ea822aae83`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/fix-run.mjs:830` — (edge-case, degraded) Failed PR text reads consume the repair budget before an agent starts
   - Scenario: Launch a repair while the new REST read returns HTTP 503. readTrustedPrText replaces the diagnostic with 'could not read the request'; the launcher records that failure with infra=false. Three such attempts exhaust the default repair budget and hold the PR despite no repair agent running. Failed reads should be recorded as infrastructure failures and discounted from that budget.
   - Class: live-reproduced (basis: Injected HTTP 503 into the real readTrustedPrText function. Executed the unchanged infrastructure classifier and ledger functions from source in memory: the error classified as infra=false, and three corresponding attempts produced count=3 and held=true. Marking those outcomes as infrastructure instead produced count=0 and held=false. The launcher's inspected catch and settle paths preserve this error message.)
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
