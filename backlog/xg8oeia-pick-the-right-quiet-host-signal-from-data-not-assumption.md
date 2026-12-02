---
kind: story
size: 3
status: open
dateOpened: "2026-12-02"
tags: []
---

# Pick the right "quiet host" signal from data, not assumption

**Pick the right "quiet host" signal from data, not assumption.** 2026-10-05 ~11:45 ET: load average 40 while CPU was 35% idle
    (29% user, 36% sys) and the disk was at ~11.8k transfers/s. NOT decided that load is useless: it counts I/O and process
    contention, which may be exactly what makes verify time out. Measure which signal (load avg, CPU idle %, disk
    queue/IOPS, or a combination) best predicts verify timeouts, using the #3991 per-phase timings and outcomes, then gate
    the load-flake reverify and heavy-admission on that. Configurable. (Held-card #27 from the operator handoff list.)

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
