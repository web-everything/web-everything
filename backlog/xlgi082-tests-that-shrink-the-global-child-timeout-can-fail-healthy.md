---
kind: story
size: 2
status: active
scaffoldedBy: "fix-8203"
dateScaffolded: "2026-12-30"
scope: ["we:scripts/__tests__/lane-pool-acquire-lane-local-refusal.test.mjs", "we:scripts/conveyor/__tests__/stand-down-cli-process.test.mjs", "we:scripts/conveyor/__tests__/parked-pr-conflict-hung-gh-bounded.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Tests that shrink the global child timeout can fail healthy calls on a loaded runner

WE_CHILD_TIMEOUT_MS caps every child call, not only the one a test hangs. lane-pool-stale-checkout L8 used 300ms and failed the merge queue of PR 8203. The refusal test (2000ms) has the same shape; the stand-down (2000ms) and hung-gh (3000ms) tests have not had their success paths traced. Give healthy calls room, or bound only the hung call, and prove each with one slow healthy call.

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
