---
kind: story
size: 2
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# A timed test can be renamed only in upper and lower case

In we:scripts/ci/__tests__/shard-assign.test.mjs, removedTestProblems refuses the removal line of a case-only rename, because existsInAnyCase finds the new file. Raised by the red team on web-everything/web-everything PR #7975 (2026-12-25). It fails safe; until then, use another name.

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

## Duplicate admission

Card 8760 covers tests no suite runs; this one is the refused case-only rename, raised by the red team on PR #7975.
