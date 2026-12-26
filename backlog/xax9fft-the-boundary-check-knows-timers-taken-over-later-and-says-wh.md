---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/constellation-boundary.mjs", "we:scripts/lib/__tests__/constellation-boundary.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# The boundary check knows timers taken over later, and says what it does with a replaced file

Three forms in which a file with its own timer name takes the global one over later pass the boundary check; and its text about a file replaced by renaming says more than the check does.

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

No card covers timers that a file takes over from the global object after it declared its own, nor the words about a file replaced by renaming; both were left by the follow-up on web-everything#8093.
