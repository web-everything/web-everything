---
kind: story
size: 2
status: open
scope: ["we:skills-src/conveyor/stuck-pr-inspect-brief.md"]
dateOpened: "2026-12-28"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8154 (head c8efc2258)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8154 (reviewed head `c8efc225855ad0d1a85b27d5c6bbec935131bdbe`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:skills-src/conveyor/stuck-pr-inspect-brief.md:67` — (failing-input, degraded) The inspection brief's new reader command cannot resolve from its dispatched working directory.
   - Scenario: An inspection following the brief runs node we:scripts/conveyor/trusted-pr-text.mjs 8154 --repo=web-everything/web-everything from its scratch directory. Node exits 1 with MODULE_NOT_FOUND before reading GitHub, leaving the inspection without the comment context it requires. The brief also prohibits fetching that text another way. Supply an absolute checkout-qualified script path or explicitly establish the checkout working directory.
   - Class: correctness-in-normal-use (basis: dispatchInspection starts spawnAgent with cwd=sessionCwd, a scratch directory outside the checkout, and the brief provides no preceding directory change. Running the exact new command from an existing bare directory reproduced exit 1 and MODULE_NOT_FOUND. A full dispatched-agent run was unavailable because the checkout lacks micromatch.)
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
