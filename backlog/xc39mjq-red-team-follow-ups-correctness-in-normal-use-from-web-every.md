---
kind: story
size: 2
status: open
scope: ["we:src/_includes/block-descriptions/popover.njk"]
dateOpened: "2026-12-28"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8156 (head c38982efc)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8156 (reviewed head `c38982efcac52269d9b9c205d176bd0e7ae78a90`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/block-descriptions/popover.njk:9` — (edge-case, degraded) Resizing a programmatically opened popover can leave focus outside the modal sheet.
   - Scenario: At width 1024, focus the page control 'after', set the popover's 'open' property to true, then resize to 320. Running this sequence through the new reference model returns form='sheet', focused='after', focusInPanel=false, and readerReaches=[]. PO-3 preserves outside focus because its only entering-sheet exception handles the trigger button, conflicting with PO-5's requirement that the background become unreachable. When entering sheet mode, preserve focus if it is inside the panel; otherwise move it into the sheet.
   - Class: correctness-in-normal-use (basis: Programmatic opening without moving outside focus and resizing while open are both explicitly supported. Their combination reproduces the conflicting state in the new reference model. This is a specification/model defect; no browser runtime failure is claimed.)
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
