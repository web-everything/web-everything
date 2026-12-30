---
kind: story
size: 2
status: open
scope: ["we:src/plateau/shell.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#398 (head fa41f64f0)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#398 (reviewed head `fa41f64f0e01c75820aac00292db1ebc0a3e573c`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/shell.ts:1049` — (edge-case, degraded) Normalized links bypass their target="_blank" behavior
   - Scenario: On https://app.plateau.app/brief, render a report containing https://app.plateau.app/delivery and click that link normally. we:report-links.ts renders it with target="_blank", but leadsTo now converts its URL to /delivery. The shell prevents the browser's default action and navigates the current tab, replacing the report. It should honor the target and open a new tab while preserving the report.
   - Class: correctness-in-normal-use (basis: The existing report renderer creates these links with target="_blank", and /delivery is a registered shell route. The click handler checks modifiers but never checks target. An isolated Node probe confirmed that this full URL previously escaped interception and now triggers preventDefault and current-tab navigation.)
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
