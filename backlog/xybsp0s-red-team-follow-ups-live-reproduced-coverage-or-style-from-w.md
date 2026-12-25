---
kind: story
size: 2
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8030 (head b368402be)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8030 (reviewed head `b368402be58a3dcaa2391476611f251c163fc5c5`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/__tests__/deploy-security.test.mjs:247` — (edge-case, degraded) The line lookup can point exclusively to a comment instead of the failing action.
   - Scenario: Input: # o/r(at)v1 jobs: build: steps: - uses: "o/r(at)v\u0031" The quoted YAML value decodes to o/r(at)v1. Because its decoded text appears only in the comment, told reports we:w.yml:1 instead of the actual failing uses on line 5. It should identify line 5. With raw values removed, the reported location is the primary diagnostic.
   - Class: live-reproduced (basis: A read-only Node probe executing the checked-out linesOf and told helpers returned only we:w.yml:1 for this input and decoded value. A separate YAML parser probe confirmed that the quoted value decodes to o/r(at)v1.)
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
