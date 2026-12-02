---
kind: story
size: 3
status: open
dateOpened: "2026-12-02"
tags: []
---

# Follow-up from #3881 (approved 2026-10-05 ~08:20 ET): test the scope-jump absolute slack

**Follow-up from #3881 (approved 2026-10-05 ~08:20 ET): test the scope-jump absolute slack.**
    `we:scripts/lib/__tests__/rebase-drop-manifest.test.mjs:467`: the tests cover the 3x multiplier but not
    `post > prev + SCOPE_JUMP_SLACK`, so deleting the slack condition passes every test. Add a case where growth
    exceeds 3x but stays within the slack, which must NOT refuse. (Held-card #23 from the operator handoff list.)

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
