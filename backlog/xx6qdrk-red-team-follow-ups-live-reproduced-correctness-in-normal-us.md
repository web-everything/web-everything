---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/adapters/alerts.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#334 (head 7575a8d24)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#334 (reviewed head `7575a8d24ee5007369cd249ef3742295221c67f9`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/adapters/alerts.mjs:205` — (failing-input, degraded) Alerts uses rounded free space and can forecast a fall that Machines rejects.
   - Scenario: At 2027-03-04T15:00:00Z, supply a watch row timestamped 14:45:00Z with freeGiB: 47.96 and text 'Atlas disk falling fast (disk watch): falling 12.0 GiB/h (&gt; 10), free 48.0 GiB'. Configure both readers for atlas and return 46.48 GiB from lib.disk. Alerts sets x-stands=true and produces a red risk headline forecasting about 4 hours; Machines omits x-fallStands. The actual fall is 1.48 GiB, below the required 1.5 GiB. Both readers should reject the forecast using the same measurement.
   - Class: live-reproduced (basis: Read-only probes executed both adapters with the same invented watch row and disk measurement, then executed the Alerts headline function. Alerts parsed the rounded text while Machines used freeGiB.)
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
