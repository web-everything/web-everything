---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/record-chart-harness-contract.md"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7991 (head 1d5d4cab0)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7991 (reviewed head `1d5d4cab0aa93a97248eaa8e8f19c91162b5a867`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/record-chart-harness-contract.md:49` — (edge-case, degraded) The grader rejects a small-overflow notice required by RC-16.
   - Scenario: Use a-record-too-short-for-its-marks: columns with values [\[500,500],[1,1],[400,100]\], on a 1750 CSS-pixel plot. Tuesday's proportional stack is 3.5 pixels, but its two marks must each occupy 2 pixels. RC-16 requires naming Tuesday as drawn longer. The longerSaid definition excludes extensions of one pixel or less and forbids naming any other record, so that required notice fails grading. The grader should permit the notice for this 0.5-pixel extension.
   - Class: live-reproduced (basis: A read-only Node probe called runVector on the existing case without any fault, using drawing plot:1750. It returned longerSaid:false against the vector's expected true. The same failure occurs at plot heights 1500 and 1999. This reproduces a fixture/contract conflict; no component rendering was claimed.)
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
