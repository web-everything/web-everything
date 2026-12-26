---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8092 (head 54abc0c8a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8092 (reviewed head `54abc0c8a5e439f1a0dc322c0851e55a4d3bdfa3`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/detail-panel.vectors.ts:60` — (edge-case, degraded) The initial-preload exception also accepts reads triggered by a later hover.
   - Scenario: Run read-ahead-under-the-pointer. Read rows 1–24 during render, read row 13 again on the first hover, then read row 1 when chosen; make no further reads. Report all reads as finished, with shown:null for the first 25 and shown:'1' for the last. judgeDetailPanel returns passed:true. The extra hover read should fail because initial drawing has finished and no row is shown. The judge groups every leading shown:null entry into the initial preload.
   - Class: live-reproduced (basis: Executed the exported judge with the shipped hover vector, this complete 26-read log, and readEveryRowAtOpen:true; observed passed:true and no wrong keys.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/detail-panel.vectors.ts:53` — (failing-input, degraded) Sparse read logs can pass validation or crash the judge.
   - Scenario: For read-ahead-after-a-jump, construct readsBegun from rows '1','13','24','12', each with shown equal to its id and running:false. Increasing the array length to 5 leaves a trailing hole, yet the judge returns passed:true. Alternatively, deleting index 0 throws TypeError when findIndex accesses read.shown. Both incomplete logs should fail readsBegun without throwing. Array.every skips the holes during validation.
   - Class: live-reproduced (basis: Executed both sparse-array inputs against the exported judge and shipped jump vector; observed acceptance for the trailing hole and an uncaught TypeError for the leading hole.)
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
