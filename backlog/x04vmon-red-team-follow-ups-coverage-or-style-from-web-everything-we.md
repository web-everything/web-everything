---
kind: story
size: 2
status: open
scope: ["we:scripts/__tests__/browser-test-folders.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8038 (head 4a41b17b2)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8038 (reviewed head `4a41b17b251433ac76d494d4dd0a883e245caffe`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/__tests__/browser-test-folders.test.mjs:24` — (edge-case, degraded) An always-false condition still counts as enabled CI coverage
   - Scenario: Pass a workflow containing jobs.browser.if = '${{ !true }}' and its sole step running 'npm run test:interaction'. The shipped enabledCommands helper returns that command, and notRunBy returns an empty array. GitHub skips this job; notRunBy should instead report 'tests/interaction' as uncovered. The off predicate recognizes only literal false conditions.
   - Class: coverage-or-style (basis: Reproduced by importing and executing the actual helpers with an in-memory workflow fixture. This demonstrates a preventive-check gap; it does not establish that the current CI workflow skips these tests.)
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
