---
kind: story
size: 3
status: open
scope: ["we:scripts/conveyor/stand-down-answer-core.mjs", "we:scripts/conveyor/__tests__/stand-down-answer.test.mjs"]
dateOpened: "2026-12-06"
tags: []
---

# STANDDOWN-RELEASE-T10-ANSWER-CORE: guard release reuse after a later answer (S2 build audit finding 3)

Reinforce card for the STANDDOWN-RERECORD-RELEASE.S2 build audit finding 3 (judged deliberate, 2026-12-05). At build b148ee99 a release stays valid when no answer lies between the answer and the release (we:scripts/conveyor/stand-down-answer-core.mjs:131; S2 prep T10 and Ruling 9; RL3 pinned at we:scripts/conveyor/__tests__/stand-down-answer.test.mjs:127). If an allowlisted poster deletes an answer in between, the release becomes valid again (test DEL1). Reinforce this so it no longer rests on the ordering rule alone. Deadline: deep prep ready by 2026-12-08 12:00 ET, before the S2.3 prototype-load.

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
