---
kind: story
size: 2
status: open
scope: ["we:src/plateau/data/data-screen.ts", "we:src/plateau/types/plan/detail.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#347 (head 3aa5987ba)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#347 (reviewed head `3aa5987ba6685cdb7574fd347ecc857f830e4da8`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/data/data-screen.ts:479` — (edge-case, degraded) Historical rows open details from the current snapshot.
   - Scenario: Select an Earlier snapshot where job-1 failed, while its current snapshot says succeeded, then tap job-1. The historical view shows the failure, but the panel reads the current successful record. Entries removed since the selected time cannot open. Details and count lists should use the snapshot displayed by the page.
   - Class: live-reproduced (basis: A read-only Node harness executed mountDataType with DOM and dependency stubs. After invoking the historical-snapshot callback, the view received the failed record while mountDetail still held the succeeded record.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/plan/detail.ts:122` — (edge-case, degraded) Simultaneous pass and fail reviews produce contradictory Plan and Reviews states.
   - Scenario: Provide two completed judge reviews for x-1 with the same endedAt timestamp, ordered pass then fail. Open x-1 in Plan: it says Its newest review passed. Reviews correctly counts the same step as sent back because its decision ordering makes failure win a timestamp tie. Plan should apply that same ordering.
   - Class: live-reproduced (basis: A read-only Node probe executed the actual Plan detail and Reviews model functions with distinct run IDs and identical timestamps. Plan reported passed while sentBack selected the failed review.)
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
