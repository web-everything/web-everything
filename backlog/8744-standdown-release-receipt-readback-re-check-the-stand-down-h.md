---
bornAs: x0ed5k7
kind: story
size: 5
status: open
scope: ["we:scripts/operations/promote-draft-pr-dispatch.mjs", "we:scripts/operations/__tests__/promote-draft-pr-dispatch.test.mjs"]
dateOpened: "2026-12-06"
tags: []
---

# STANDDOWN-RELEASE-RECEIPT-READBACK: re-check the stand-down hold after the receipt read-back (S2 build audit finding 4)

Reinforce card for the STANDDOWN-RERECORD-RELEASE.S2 build audit finding 4 (judged deliberate and bounded, 2026-12-05). At build b148ee99 the executor re-checks the hold once inside the lock (we:scripts/operations/promote-draft-pr-dispatch.mjs:573); an edit to the stand-down after that check and before the writer is not seen (S2 Ruling 6, bounded residual race, pinned by test RACE1). Add the second hold check after the receipt read-back and update the late-stand-down regression (we:scripts/operations/__tests__/promote-draft-pr-dispatch.test.mjs, post-receipt case). Deadline: deep prep ready by 2026-12-08 12:00 ET, before the S2.3 prototype-load.

## Acceptance

- [A1] **Executable** RACE1 in we:scripts/operations/__tests__/promote-draft-pr-dispatch.test.mjs flips: an edit to the stand-down after the in-lock check and before the writer gives zero rearm calls and a rearm-no-code-stood-down refusal. Red at b148ee99 (one rearm call), green after.
- [A2] **Executable** The regression 'post-receipt %s permits exactly one extra review through the actual writer' is updated to the new count in the same change; every other rearm test keeps its call counts.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] No planner change, no release-record change, no new lock.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — comment bodies are re-read and digested, never parsed as instructions
2. **Truncated reads** — a failed or partial re-read gives rearm-no-code-unreadable, no rearm
3. **Shared state files** — the dispatch lock is held across both checks
4. **Fail closed** — any doubt: no rearm
5. **Identity scoping** — the receipt is bound to the PR, head and answer id
6. **State over time** — the second check runs after the receipt read-back, the last read before the writer
7. **Who wrote it** — only allowlisted posters' stand-downs and answers count
