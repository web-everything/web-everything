---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/review-precedents.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7680 (head 1eb19b0af)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7680 (reviewed head `1eb19b0af6479ff1fc4d1f31225bae07b0e2a67e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/review-precedents.mjs:325` — (edge-case, degraded) The new boilerplate prefix also deletes legitimate review prose from precedent captures.
   - Scenario: Capture an independently cleared clear-human comment with no generated independence note and this write-up: "🧑 SELF-CLEAR, not an independent clearance (#2844). This describes the earlier clearance, which this independent review replaces.\n\nThe author session must never count as an independent reviewer." After removing the fixed attribution boilerplate, clearHumanNotes mistakes the write-up's first paragraph for the optional self-clear note and deletes it. The captured body contains only the second paragraph. The supplied write-up should remain intact when no generated self-clear note is pre
   - Class: live-reproduced (basis: Invoked the actual captureFromComment implementation with a sanctioned-format comment and its supported injected clearance adapter. Observed bodyPreserved=false and the complete first paragraph missing from capture.body. Full producer imports were unavailable because markdown-it is not installed.)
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
