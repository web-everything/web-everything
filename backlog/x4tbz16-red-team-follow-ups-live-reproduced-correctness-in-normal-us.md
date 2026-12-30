---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/signs.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#395 (head 1a80c6b20)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#395 (reviewed head `1a80c6b20991010d345d160224a07fa87588068c`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/signs.mjs:365` — (edge-case, degraded) A trailing blank line after the generated footer invalidates a valid launch.
   - Scenario: Use the valid task 'Route: build\nLaunch: 701dc882479d kind=code-change\ndo it', followed by '\n\nModel-route: sonnet (route build)\nWake rule: continue.\n\n'. With securityWork='no' and an empty open-work list, sawTask leaves proven undefined and suppresses the session's line. Removing one final newline restores the proof. Trailing blank whitespace should be normalized before recognizing the footer, consistent with the existing task hash normalization.
   - Class: live-reproduced (basis: Read-only Node probes reproduced the failed proof through sawTask and whyNoLine. A six-session fixture passed through finished and linesOf produced six lines with one final newline and only five with the extra blank line; totals remained unchanged.)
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
