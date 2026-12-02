---
kind: story
size: 3
status: open
dateOpened: "2026-12-02"
tags: []
---

# Soak-replay-gate goes red for a missing waiver/break, costing a whole ci-heal dispatch

**Soak-replay-gate goes red for a missing waiver/break, costing a whole ci-heal dispatch.** 16 ci-heal sessions
    (~320 min) existed mainly to add a soak waiver line to the PR body or to write a break scenario: ci-heal-3930
    (10/4 15:39), ci-heal-3964 (10/4 20:36), ci-heal-3968 (10/4 21:19), ci-heal-3972 (10/5 03:05), ci-heal-3982
    (10/5 07:27). Fix: the build/fix briefs and `pr-land` require the soak declaration (break scenario or a truthful
    waiver) before the PR opens, with a pre-push check that runs the soak-gate classifier locally. (Held-card #33 from the operator handoff list.)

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
