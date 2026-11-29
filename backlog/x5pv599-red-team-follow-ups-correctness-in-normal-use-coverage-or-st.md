---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/review-dispatch.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#7622 (head d2dd81098)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7622 (reviewed head `d2dd81098cf98ed14d9948c9334b2e20e1960c38`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/review-dispatch.mjs:544` — (failing-input, degraded) Git-quoted prompt filenames bypass the new review-directory check
   - Scenario: A missing commit changes skills-src/review/é.md. With Git's default core.quotePath behavior, behindFiles receives and preserves the quoted path "skills-src/review/\303\we:251.md". Its leading quote defeats startsWith('skills-src/review/'), and neither the explicit list nor closure matches it. A clean adopted clone with reported lag and no exceptions therefore dispatches through off-path tolerance. Changes anywhere under the declared review directory should be recognized and refused.
   - Class: correctness-in-normal-use (basis: A read-only Git probe confirmed the quoted representation. Feeding that representation through production behindFiles and assertMainNotStale, using the production regex, prefix and closure checks, reproduced guardPath=off-path. The explicit file list has no matching entry.)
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
