---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/operator-hold-label-write.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7675 (head 1d1273531)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7675 (reviewed head `1d127353190702927844a5e3e18bb199e90653dc`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/operator-hold-label-write.mjs:62` — (failing-input, degraded) Harmless comment text is rejected as an operator-hold removal
   - Scenario: Call runGhSync(['pr','comment','7','--repo','o/r','--body','--remove-label=hold:operator']). It throws 'operator hold removal refused' before transport IO. The token is the value of --body, so this operation only posts text and should succeed. The guard scans every argv element as an independent flag without accounting for option values.
   - Class: live-reproduced (basis: Directly reproduced through the exported runGhSync function with an injected transport. The protection error occurred before the transport was invoked; no files or GitHub state were changed.)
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
