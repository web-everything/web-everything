---
kind: story
size: 2
status: open
scope: ["we:blocks/app-shell/AppShell.ts"]
dateOpened: "2026-12-19"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from frontier-ui/frontierui#63 (head 024eab30f)

Filed mechanically by the red-team gate: the post-accept red team on frontier-ui/frontierui#63 (reviewed head `024eab30f29b2dbae5b0e5db88b8021d46b5304b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:blocks/app-shell/AppShell.ts:200` — (failing-input, degraded) Icon-only links become unnamed compact controls
   - Scenario: At 390px, supply a nav containing an anchor with href /inbox, aria-label Inbox, and an aria-hidden SVG without text. The compact copy has empty text and no accessible label, leaving an unnamed navigation control. It should retain the source link's accessible name.
   - Class: live-reproduced (basis: Actual compact output in Happy DOM had empty textContent and no aria-label, while the source anchor retained aria-label Inbox.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:blocks/app-shell/AppShell.ts:196` — (edge-case, degraded) Source navigation mutations discard compact keyboard focus
   - Scenario: At 390px, focus a compact navigation link, then change aria-current on its source anchor. The mutation callback destroys and recreates the entire compact bar; focus falls to body. Updating navigation state should preserve focus on the corresponding surviving destination.
   - Class: live-reproduced (basis: Happy DOM confirmed the compact anchor was focused before mutation, disconnected afterward, and document.activeElement became BODY.)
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
