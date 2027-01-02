---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/adapters/sessionmap.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#452 (head 5dded0cc1)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#452 (reviewed head `5dded0cc19ff50c6eaf62a748f782b618007fd30`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/adapters/sessionmap.mjs:34` — (failing-input, degraded) The new model allowlist discards valid GPT model names.
   - Scenario: A session using gpt-4o or gpt-4o-mini is now delivered with model set to "Other model". The GPT pattern requires a digit followed by a decimal, an allowed hyphen suffix, or the end, so it rejects the legitimate 4o family. Dated snapshots such as gpt-4.1-2025-04-14 are also rejected. These recognized model IDs should retain their names; otherwise distinct models become indistinguishable.
   - Class: live-reproduced (basis: Read-only Node probes reproduced the rejection through modelName and through shaped → openLeave → openRecords. The resulting gpt-4o session contained model "Other model", and openFits accepted that delivery.)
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
