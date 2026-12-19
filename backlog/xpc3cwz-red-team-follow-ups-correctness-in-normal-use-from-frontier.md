---
kind: story
size: 2
status: open
scope: ["we:blocks/breadcrumb/BreadcrumbElement.ts"]
dateOpened: "2026-12-19"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from frontier-ui/frontierui#65 (head d3654a67b)

Filed mechanically by the red-team gate: the post-accept red team on frontier-ui/frontierui#65 (reviewed head `d3654a67bb176447eabce036fb2281b28f2caa2d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:blocks/breadcrumb/BreadcrumbElement.ts:102` — (failing-input, degraded) Escape stops working after expansion moves focus to an ancestor
   - Scenario: Render Home → Section → Category → Parent → Current and narrow until Section and Category collapse. Activate the disclosure: focus moves to Section. Press Escape there: the trail stays expanded and focus stays on Section. Escape should collapse the trail and return focus to the disclosure. The inherited keydown listener is attached only to the sibling button.
   - Class: correctness-in-normal-use (basis: Executed the source in an in-memory DOM fixture with mocked widths: Escape on the focused ancestor left aria-expanded true; Escape on the button changed it to false. No real-browser verification.)
   - Claude's re-check: demonstrated break
2. `we:blocks/breadcrumb/BreadcrumbElement.ts:68` — (edge-case, degraded) Resizing can hide the focused ancestor without transferring focus
   - Scenario: Render Home → Section → Category → Parent → Current wide enough to show every item. Focus the Section link, then narrow until Section and Category collapse. The resize handler hides Section's row without relocating focus. It should preserve the focused item's visibility or move focus to the disclosure before hiding it.
   - Class: correctness-in-normal-use (basis: The source probe confirmed that resizing changes the focused link's parent to hidden. CSS gives that row display:none, and the resize path contains no focus transfer. Browser-specific blur behavior was not tested.)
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
