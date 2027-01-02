---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/changes/model.ts", "we:src/plateau/types/holds/views.ts", "we:src/plateau/types/plan/board.ts"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#464 (head 45eb32080)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#464 (reviewed head `45eb320805b38b672cb137a167e37ac8ea1d4d8e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/changes/model.ts:165` — (edge-case, degraded) Unknown change states and standings still produce definite ownership claims
   - Scenario: Take an open change with an inactive person holder, stage 'fix', and standing 'waiting'. Replace either state or x-standing with 'zq-held-up'. waitsForSure returns true and mayWait returns false. Changes consequently reports an exact '1 change waits for you' and recommends looking at it as definitely waiting for a person. With only this uncertain candidate, ownership should be 'Not known'; additional certain candidates should produce a lower bound.
   - Class: correctness-in-normal-use (basis: Fileless probes of the helper bodies confirmed both results. The new certainty predicate checks holder vocabulary but leaves unknown state and standing values definite; its consumers use that result for counts and recommendations.)
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/holds/views.ts:64` — (edge-case, degraded) Unknown answers outside Plan are still counted as definitely held
   - Scenario: Provide a single hold with x-record='hold', x-row='a', id='a', change='repo#1', answer='zq-held-up', and x-source='labels repo'. The heading selects 'Held outside the plan: 1' because heldOutside includes every answer except 'holds-nothing'. This bypasses the new unknown-answer fallback. Since the unknown answer might hold nothing, the heading should report uncertainty rather than one definite hold.
   - Class: correctness-in-normal-use (basis: The source path and a fileless predicate probe confirm that this record enters the definite outside count. The added test covers an unknown answer from Plan, whose heading takes a different branch.)
   - Claude's re-check: demonstrated break
3. `we:src/plateau/types/plan/board.ts:59` — (edge-case, degraded) The new unknown-stage column discards supplied lane totals
   - Scenario: Provide a lane record with id='future-stage' and x-count=100, plus one listed step with x-lane='future-stage'. The new column displays 'Stage not known 1', and its detail list also totals one. Steps are mapped into the synthetic 'unknown' lane, but counts remain keyed by 'future-stage'. For this single unfamiliar lane, the supplied total should remain 100, with one step listed and 99 unnamed.
   - Class: correctness-in-normal-use (basis: A fileless probe confirmed the synthetic-lane lookup falls back to the listed length. Both board and detail count lookups use the synthetic id without remapping source totals; partial lane listings are supported by the existing reader.)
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
