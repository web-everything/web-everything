---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/file-item-io.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8203 (head 0d945d65b)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8203 (reviewed head `0d945d65b8f10b4fea12ac32d49fc66934bda1bc`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/file-item-io.mjs:67` — (edge-case, degraded) A valid origin URL ending in .git/ prevents filing
   - Scenario: Use a real WE lane with its own backlog and origin URL https://github.com/web-everything/web-everything.git/. Filing through WE_FILE_ITEM_ROOT now rejects it with 'cards are not filed for this repository': originSlugOf returns null for the trailing slash. Normalize the URL before comparing repository identity so this valid spelling permits filing.
   - Class: correctness-in-normal-use (basis: A read-only probe supplying that exact git remote output reproduced originSlugOf returning null. The newly added comparison therefore rejects it before filing. Full filing execution was unavailable because this checkout lacks gray-matter.)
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
