---
bornAs: xnavwlt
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

- [A1] **Executable** DEL1 in we:scripts/conveyor/__tests__/stand-down-answer.test.mjs flips: answer A, answer B, release R, then B deleted gives R void (count 1). Red at b148ee99 (count 0), green after.
- [A2] **Executable** The RL3 rows stay as they are: A, B, R gives R void; A, R, B gives R valid.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] No change to how answers parse, and no change to main's answer-supersede rule.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — edited or deleted comments change the bound span and void R
2. **Truncated reads** — an incomplete thread makes R invalid
3. **Shared state files** — decided in this card's deep prep: telling 'B deleted' from 'B never existed' may need a durable record, whose writer and scope that prep names
4. **Fail closed** — any throw: R invalid
5. **Identity scoping** — the span binding is per PR thread
6. **State over time** — a later deletion or insertion between A and R voids R
7. **Who wrote it** — same as card 3
