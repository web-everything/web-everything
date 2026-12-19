---
kind: story
size: 2
status: open
scope: ["we:blocks/app-shell/AppShell.ts"]
dateOpened: "2026-12-19"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from frontier-ui/frontierui#63 (head 56894f2b0)

Filed mechanically by the red-team gate: the post-accept red team on frontier-ui/frontierui#63 (reviewed head `56894f2b048f85ae3de2a3a0b9d1dbfc1b06c38f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:blocks/app-shell/AppShell.ts:201` — (failing-input, degraded) Compact navigation discards accessible names from icon-only links.
   - Scenario: At a 390px viewport, mount responsiveNav with nav containing &lt;a href="/home" aria-label="Home"&gt;&lt;svg aria-hidden="true"&gt;&lt;/svg&gt;&lt;/a&gt;. The sidebar becomes hidden, and its compact replacement has empty text and no aria-label: the destination becomes an unnamed, visually blank control. Preserve the source's accessible name and provide a visible compact label.
   - Class: live-reproduced (basis: An in-memory Happy DOM probe against the checked-out implementation produced a compact anchor with an empty label span and no accessible-name attributes; the source retained aria-label="Home".)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:blocks/app-shell/AppShell.ts:254` — (edge-case, degraded) Updating source navigation removes keyboard focus from the compact bar.
   - Scenario: At a 390px viewport, mount two navigation links, focus the second compact link, then set aria-current="page" on its source link, as a router would after navigation. The mutation handler destroys and recreates the compact bar, disconnecting the focused anchor and leaving focus on BODY. Preserve the corresponding compact link's focus when updating navigation, unless application code intentionally moves focus elsewhere.
   - Class: live-reproduced (basis: An in-memory Happy DOM probe observed the second compact anchor focused before the mutation; after observer delivery, that anchor was disconnected, document.activeElement was BODY, and the replacement link was unfocused.)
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
