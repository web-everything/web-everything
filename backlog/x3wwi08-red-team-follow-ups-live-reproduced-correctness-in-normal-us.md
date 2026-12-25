---
kind: story
size: 2
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7975 (head 15a714528)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7975 (reviewed head `15a7145285f887ec5d5b0a3b73c27505f8b330d2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/ci/__tests__/shard-assign.test.mjs:123` — (edge-case, degraded) Case-only test renames cannot pass freshness validation
   - Scenario: Rename a timed test from we:jsxRenderer.test.ts to we:JSXRenderer.test.ts within the same directory, and add the required old-path removal entry naming the discovered new path as replacedBy. existsInAnyCase matches the replacement and rejects the entry because 'the file is still there'. Removing the entry instead leaves the old timing key undiscovered. A discovered case-only rename should pass without requiring an author to edit the bot-owned timing list.
   - Class: live-reproduced (basis: Executed the actual validation helpers in memory against the existing we:JSXRenderer.test.ts file, supplying the old lowercase timing key and a suite containing the replacement. unfoundTimed returned no missing entries, but removedTestProblems rejected the valid rename. No files were modified.)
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
