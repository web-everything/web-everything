---
kind: story
size: 3
status: open
dateOpened: "2026-12-02"
tags: []
---

# Code changes take 10–25 min to go live on a daemon

**Code changes take 10–25 min to go live on a daemon.** Stacked delays: (a) rebuild smoke (dispatch dry-run
    90–180 s); (b) lock wait for reader ticks (up to 900 s since #3987); (c) the #4044 restart gate (the process must have
    run 600 s before restarting onto new code). Options: lower the restart gate to ~120 s (configurable; flapping is now
    prevented by restart-on-HEAD-move); let an operator-registered overlay restart immediately; cache the smoke dry-run
    result per tree hash. Operator asked "why do daemons take so long to start" 2026-10-05 ~11:50 ET. (Held-card #29 from the operator handoff list.)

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
