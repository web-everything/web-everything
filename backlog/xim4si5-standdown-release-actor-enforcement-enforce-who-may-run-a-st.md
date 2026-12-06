---
kind: story
size: 5
status: open
scope: ["we:scripts/conveyor/stand-down-answer.mjs", "we:scripts/conveyor/__tests__/stand-down-answer.test.mjs", "we:scripts/conveyor/rearm-review.mjs", "we:scripts/conveyor/__tests__/rearm-review.test.mjs"]
dateOpened: "2026-12-06"
tags: []
---

# STANDDOWN-RELEASE-ACTOR-ENFORCEMENT: enforce who may run a stand-down release write (S2 build audit finding 2)

Reinforce card for the STANDDOWN-RERECORD-RELEASE.S2 build audit finding 2 (judged deliberate and bounded, 2026-12-05). At build b148ee99 the release write at we:scripts/conveyor/stand-down-answer.mjs:108 is checked by flags only (S2 Ruling 5): any credentialed session can run it, and nothing proves the Orchestrator runs it under R1012. The gap is pre-existing (S2 prep line 13, Ruling 8), and includes running we:scripts/conveyor/rearm-review.mjs directly. Make the actor rule enforced, not only stated. Deadline: deep prep ready by 2026-12-08 12:00 ET, before the S2.3 prototype-load.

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
