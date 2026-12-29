---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/brief/reports-views.ts", "we:tools/live-adapters/reports.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#386 (head 61661a6fb)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#386 (reviewed head `61661a6fb6249941d24866e8afc7195dac7e9117`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/brief/reports-views.ts:124` — (edge-case, degraded) Withholding an open question can make the hosted page say “Nothing needs you.”
   - Scenario: Clear a short report with needs:[{ask:'Pick a fence colour',done:'Chosen',skip:'It stays white'},{ask:'Choose a bench colour',skip:'It stays white'}], holding needs:1. The delivery contains the closed question and cut:true. The hosted conversion sets x-cut:true, but partCut and cutShort ignore it. Rendering produces “Nothing needs you” despite the withheld open question. Searching this report among earlier reports for “bench” also produces “No earlier report says that.” Both claims should indicate that the incomplete report cannot establish absence.
   - Class: live-reproduced (basis: A read-only Node probe executed the production mayLeave, fromSite, shownOf, parts, cutShort and claim functions with minimal DOM stubs. It observed both quoted claims with x-cut:true and cutShort:false.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:tools/live-adapters/reports.mjs:302` — (failing-input, degraded) An explicitly empty question list becomes a missing question list.
   - Scenario: Clear and send {at:'2030-01-05T07:30:00Z',short:true,title:'Garden report',needs:[],watch:[{text:'The bench is done'}]}. leaving drops needs because its array is empty, without setting cut. The hosted page consequently renders “Needs you” and “Not known: a list of questions was not found.” The same original report renders “Nothing needs you” locally. An explicitly recorded empty list should retain that meaning after delivery.
   - Class: live-reproduced (basis: A read-only Node probe passed this input through production mayLeave and fromSite, then rendered production parts with minimal DOM stubs. It observed the differing local and hosted question-status text.)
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
