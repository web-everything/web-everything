---
kind: story
size: 2
status: open
scope: ["we:custom-elements.json"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8219 (head 1b4ec4cee)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8219 (reviewed head `1b4ec4cee3c41e1c16c4982ffe0f942233693718`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:custom-elements.json:2126` — (failing-input, degraded) All five new manifest modules export references to nonexistent declarations.
   - Scenario: Resolve the export declaration for (at)we:frontierui/blocks/copy-button/index.ts: it names CopyButton, but the module declares only CopyButtonElement, so lookup returns undefined. The same failure occurs for StateoftheData, PressArea, RelativeTime and StatusLine. Manifest consumers following these references cannot resolve the new components. Each export should reference its actual declared class; authoring explicit exports in the block data would also prevent regeneration from restoring the invalid references.
   - Class: live-reproduced (basis: A read-only Node probe resolved every new export's module and searched its declarations for the referenced name. All five lookups returned false, and the validation exited with status 1.)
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
