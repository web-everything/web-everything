---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/holds/records.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#401 (head 1f3097fdb)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#401 (reviewed head `1f3097fdb469c84f54e1187833580ae8bd20de83`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/holds/records.mjs:108` — (failing-input, degraded) Layer explanations discard the proof requirements that distinguish their rules.
   - Scenario: Give organisation org a reason risk with needs ['proof'], proof ['way'], longest P2D and atEnd release. Give scope docs, matching docs/**, the same reason except proof ['quote']. A hold references both version-1 layers; its change touches src/a and docs/a. chainOf correctly selects quote proof for docs, but recordsOf removes that requirement from its entire output. It sets x-differs while both layer explanations show identical time and end rules; the Reason link shows only the organisation's way proof. Preserve and display each layer's proof requirements so the reader can discover which rules
   - Class: live-reproduced (basis: A read-only Node probe asserted that chainOf returns proof ['quote'] for the docs part, while recordsOf contains no quote value anywhere and marks the hold x-differs. The detail renderer displays only the retained time and end fields.)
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
