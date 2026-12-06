---
bornAs: xim4si5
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

- [A1] **Executable** Red-green test in we:scripts/conveyor/__tests__/stand-down-answer.test.mjs: a releasing write whose actor is not proven to be the R1012 operator actor exits non-zero, makes zero gh pr comment calls and prints a named refusal; the proven actor still posts exactly one release record. Red at b148ee99, green after.
- [A2] **Executable** Red-green test: we:scripts/conveyor/rearm-review.mjs run directly with a no-code answer while an earlier unresolved stand-down is held makes zero rearm writes.
- [A3] Live proof: on #7483, a refused run leaves the comment count and labels the same before and after (command set in this card's deep prep).

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] No change to the answer or release-record format, the parse rules, or who may post answers.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — actor and channel values are checked shapes, never proof of who runs it
2. **Truncated reads** — an incomplete thread refuses the write
3. **Shared state files** — n/a: writes only a GitHub comment, no local state file
4. **Fail closed** — actor not proven: refuse, no write
5. **Identity scoping** — only the R1012 operator actor may write a release
6. **State over time** — the actor rule is read at write time, never cached
7. **Who wrote it** — the running session's identity, not a flag value
