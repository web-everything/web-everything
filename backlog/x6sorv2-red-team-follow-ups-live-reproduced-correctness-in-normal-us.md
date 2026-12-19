---
kind: story
size: 2
status: open
scope: ["we:blocks/app-shell/AppShell.ts"]
dateOpened: "2026-12-19"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from frontier-ui/frontierui#63 (head 3e0f74062)

Filed mechanically by the red-team gate: the post-accept red team on frontier-ui/frontierui#63 (reviewed head `3e0f74062601f2bb9e084f998b979da86faafe25`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:blocks/app-shell/AppShell.ts:201` — (failing-input, degraded) Compact navigation drops accessible names from icon links
   - Scenario: At a 390px viewport, supply an anchor with href='/home', aria-label='Home', and an empty decorative SVG. The compact copy uses only textContent, producing a blank link without an accessible name. It should retain the source link's Home label.
   - Class: live-reproduced (basis: An in-memory Happy DOM probe confirmed the source had aria-label='Home', while the generated compact anchor had empty label text and no naming attribute.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:blocks/app-shell/AppShell.ts:254` — (edge-case, degraded) Updating source navigation removes the focused compact link
   - Scenario: At a 390px viewport, focus a compact navigation link, then update the corresponding source anchor's aria-current attribute, as routing normally does. The mutation handler rebuilds the entire compact bar, disconnecting the focused anchor and leaving focus on BODY. Updating current-page state should preserve focus on the corresponding destination.
   - Class: live-reproduced (basis: An in-memory Happy DOM probe focused the compact anchor and changed source aria-current. After mutation delivery, the original anchor was disconnected, BODY was active, and the replacement anchor was unfocused.)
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
