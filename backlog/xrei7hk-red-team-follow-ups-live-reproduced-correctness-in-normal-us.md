---
kind: story
size: 2
status: open
scope: ["we:blocks/breadcrumb/BreadcrumbElement.ts"]
dateOpened: "2026-12-19"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from frontier-ui/frontierui#65 (head 0937bd378)

Filed mechanically by the red-team gate: the post-accept red team on frontier-ui/frontierui#65 (reviewed head `0937bd378edc39ca367342da44aa1557c45180b9`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:blocks/breadcrumb/BreadcrumbElement.ts:102` — (edge-case, degraded) Escape fails after keyboard expansion moves focus to a revealed ancestor
   - Scenario: In an overflowing standalone breadcrumb, focus the ellipsis and press Enter. Expansion moves focus to the first revealed ancestor. Press Escape there: the trail remains expanded and focus stays on the ancestor because the inherited keyboard listener is attached only to the sibling button. Escape should collapse the disclosure and restore button focus. The added test misses this by dispatching Escape directly to the button.
   - Class: live-reproduced (basis: Reproduced with the actual disclosure implementation: Enter focused Section; Escape dispatched from that focused link left aria-expanded=true. Dispatching Escape directly to the button collapsed it and restored focus.)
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
