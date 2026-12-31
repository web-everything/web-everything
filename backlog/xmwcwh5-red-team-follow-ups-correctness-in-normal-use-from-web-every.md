---
kind: story
size: 2
status: open
scope: ["we:src/_data/blocks/event-behaviors.json"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8270 (head dc96e91b0)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8270 (reviewed head `dc96e91b00e48455a608cb3a9e4667d9bdc059b3`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_data/blocks/event-behaviors.json:21` — (failing-input, degraded) The context and parser documentation correction never reaches the block page.
   - Scenario: Open /blocks/event-behaviors/. The new contextResolution and updated parserResolution fields are never rendered by we:src/block-pages.njk. Instead, it includes the unchanged event-behaviors description, which still prescribes arg-* arguments and Action IDs without documenting customContexts:* or customExpressionParsers. Update the description or render these fields so readers receive the corrected contract.
   - Class: correctness-in-normal-use (basis: Verified the complete block-page template, its card macro, and the included description: none renders the changed fields. This is a deterministic documentation omission established from the rendering path; no live render was run.)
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
