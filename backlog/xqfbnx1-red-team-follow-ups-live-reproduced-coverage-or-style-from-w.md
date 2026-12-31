---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/file-field.fixture.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8261 (head 58fa16523)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8261 (reviewed head `58fa16523ca880f563c1e24ca888dd923d278587`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/file-field.fixture.ts:129` — (failing-input, degraded) The new minus check rejects range dashes preceded by Unicode digits.
   - Scenario: holds('١-5 MB', '5 MB') returns false, as do the fullwidth-digit and Devanagari-digit equivalents. The control holds('1-5 MB', '5 MB') returns true. The contract defines a hyphen preceded by a digit as a dash, so these inputs should also return true. The new lookbehind uses ASCII-only \d and incorrectly treats the hyphen as a minus.
   - Class: live-reproduced (basis: Executed the current holds function body in Node with only TypeScript annotations removed; observed false for Arabic-Indic, fullwidth and Devanagari preceding digits, versus true for the ASCII control.)
   - Also class: coverage-or-style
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
