---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8092 (head cada12980)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8092 (reviewed head `cada12980f6c9e144f9561fe481b2ba0fad00bdb`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/detail-panel.vectors.ts:61` — (failing-input, degraded) Hover-triggered whole-list reads pass as initial-draw reads
   - Scenario: Run read-ahead-under-the-pointer with no reads during render. On hover of row 13, read records 1 through 24, then read record 1 when chosen. Report the first 24 reads with shown:null and the final read with shown:'1', all running:false. The judge returns passed:true. It treats the entire prefix before the first choice as initial-draw reads, so the hover can trigger unrestricted whole-list loading. These reads should fail readsBegun because the exception applies only when the list is first drawn.
   - Class: live-reproduced (basis: Called the shipped judge with the shipped pointer vector and this complete observation log using Node; observed passed:true and wrong:[] without falsifying any shown value.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/detail-panel.vectors.ts:53` — (edge-case, degraded) Sparse read logs either pass validation or crash the judge
   - Scenario: For read-ahead-after-a-jump, construct readsBegun from records '1','13','24','12', each with shown equal to its id and running:false. Increasing its length from four to five leaves a trailing hole but still returns passed:true. Prepending a hole instead throws TypeError when findIndex accesses read.shown. Array.every skips holes, bypassing the entry validation. Both malformed logs should return readsBegun among the wrong keys without throwing.
   - Class: live-reproduced (basis: Direct Node calls to the shipped judge reproduced both the trailing-hole false pass and the leading-hole TypeError; the dense control log passed normally.)
   - Also class: coverage-or-style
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
