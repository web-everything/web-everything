---
kind: story
size: 1
status: open
scope: ["we:scripts/readiness/remote-exec.mjs", "we:scripts/readiness/__tests__/heavy-admission-outside-words.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# A warning callback's answer that nobody can watch: say the limit where the code is

Remote exec watches the answer of a warning callback and of the warning sink, so that a rejected promise does not end the process. One form stays: a native promise whose constructor property throws and can not be redefined. Only code in our own process can make it. The code should say so, and a test should hold that the warning itself is saved.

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

No card names the warning callback or the sink of remote-exec; #8097 repaired every form that ordinary code can return and leaves one that only code written for it can
