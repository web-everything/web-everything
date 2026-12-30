---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/plan/now.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#400 (head cfcf73530)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#400 (reviewed head `cfcf73530357516ed49473505fc2554b6d222572`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/plan/now.ts:95` — (edge-case, degraded) An unmatched failed review produces “No review waits.”
   - Scenario: While paused, receive a complete reviews snapshot containing one judge review with verdict='fail', x-status='done', x-noStep=1, subject.card='step:abc', and endedAt='2027-03-10T11:00:00Z'. sentBack excludes this report, so moving displays “No review waits.” It should acknowledge the unmatched send-back or limit its reassurance to known steps, as the Reviews page already does.
   - Class: live-reproduced (basis: A read-only Node probe executed the checked-out moving and sentBack function bodies with presentation stubs and observed “No review waits.” The reviews adapter emits x-noStep for unmatched reports without necessarily marking the snapshot partial.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/plan/now.ts:101` — (failing-input, degraded) Plan holds are incorrectly counted as stopped changes.
   - Scenario: While paused, receive a current, complete holds snapshot whose only hold has change='STEP-1', x-source='plan', answer='cannot-tell', because='kind-not-given', and x-note='Waiting for the builder'. The panel displays “1 change can’t go on” despite there being no held change. It should distinguish plan steps from changes and keep ordinary builder waits out of this change count.
   - Class: live-reproduced (basis: A read-only Node probe passed a plan entry through the repository's recordsOf mapper and executed the checked-out moving function with presentation stubs, observing “1 change can’t go on.” Existing Holds views explicitly separate these plan steps from changes.)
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
