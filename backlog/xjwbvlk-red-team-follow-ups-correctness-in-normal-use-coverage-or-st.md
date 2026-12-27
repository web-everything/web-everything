---
kind: story
size: 2
status: open
scope: ["we:scripts/fui-adherence.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from plateauapp/plateau-app#369 (head 247cd69e1)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#369 (reviewed head `247cd69e1c9c7b428f010cfe52300b78931dace4`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/fui-adherence.mjs:156` — (edge-case, degraded) Radio grouping uses the ancestor form instead of the actual form owner
   - Scenario: Count &lt;form id="shared"&gt;&lt;input type="radio" name="choice"&gt;&lt;/form&gt;&lt;form id="other"&gt;&lt;input type="radio" name="choice" form="shared"&gt;&lt;/form&gt;. Both radios belong to form shared and constitute one group, but closest('form') returns different ancestors, so the counter reports two radio groups. Group by the radio's form property instead.
   - Class: correctness-in-normal-use (basis: The HTML form attribute overrides ancestor ownership. A read-only Node probe using a minimal element tree reproduced radio-group n=2 for this structure; the correct count is 1.)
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
