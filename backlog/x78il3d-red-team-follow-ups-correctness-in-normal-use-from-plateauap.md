---
kind: story
size: 2
status: open
scope: ["we:src/plateau/data/ui.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#378 (head 41918c69c)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#378 (reviewed head `41918c69cc6ca75d1c488e169fd6b383a21de597`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/data/ui.ts:556` — (edge-case, cosmetic) Quiet-session deep links highlight only the title instead of the selected row
   - Scenario: With sample data selected, open /sessions?item=sample-7 (Docs cleanup). Its quiet-session row now uses we-record-row instead of li. markWanted() in we:src/plateau/data/things.ts still finds the selected container using closest('li, tr, details'), so it falls back to the title anchor and applies pl-thing-chosen there. The selection outline and background cover only the title; they should cover the complete row, including its note and age, as before.
   - Class: correctness-in-normal-use (basis: Source-level evidence: the sample identifies sample-7 as quiet; the Sessions view renders quiet entries through rows(); the new slotted rows have no native list-item ancestor. The unchanged selection helper therefore selects the anchor. Runtime verification was unavailable because dependencies are absent.)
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
