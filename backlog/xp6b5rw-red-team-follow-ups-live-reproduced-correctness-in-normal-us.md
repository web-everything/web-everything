---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/context/details.ts", "we:src/plateau/types/research/details.ts"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#388 (head 80c087a70)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#388 (reviewed head `80c087a700a11e3b8ff56b3701a48efad867a27f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/context/details.ts:216` — (failing-input, degraded) The unused-context detail list silently drops results included in its opening count.
   - Scenario: Give one session 13 tool results exceeding 2,000 tokens, each containing a distinct new word, followed by 10 replies that reuse none of those words. The adapter reports x-unusedCount=13 but retains only 12 x-items. Opening the new unused-results list shows 12 entries without a truncation notice or total. It should preserve the reported total and explicitly identify the incomplete list, or show all 13 results.
   - Class: live-reproduced (basis: A read-only Node probe executed the existing adapter's feed and record functions and the new detail-list builder in memory: reported count 13, retained items 12, list entries 12.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/research/details.ts:67` — (edge-case, degraded) Study detail lists collapse multiple results for the same registration.
   - Scenario: Supply one trialRegistration and two resultReport records referencing it: an earlier pass and a later fail. Answers counts two studies and two planned studies, but either new count link opens only one entry because questions deduplicates by trial ID. The Yes list also loses the earlier passing result. Study lists should retain every result counted by Answers; registration deduplication should apply to lists of planned questions.
   - Class: live-reproduced (basis: A read-only Node probe executed learned and the new list builders with these records. Answers counted two studies; studies and studiesPlanned each returned one entry, and the Yes list returned zero.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break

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
