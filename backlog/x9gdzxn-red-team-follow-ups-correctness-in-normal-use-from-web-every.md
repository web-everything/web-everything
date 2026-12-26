---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8061 (head 31d6cfc5a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8061 (reviewed head `31d6cfc5aea33fb901709aa39ceeab7b7b794e5d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/detail-panel.vectors.ts:468` — (failing-input, degraded) The new abort walk rejects valid prefetch windows wider than three rows.
   - Scenario: Run abort-after-a-row-beside with a panel that prefetches four records on each side and aborts requests outside that moving window. After choosing rows 1 through 12, records 8 through 16 remain legitimately wanted. The case requires record 8 to be aborted, so judgeDetailPanel returns passed:false with wrong:['abortedReads']. The standard requires aborting answers that are no longer wanted and specifies no three-row prefetch cap. This valid strategy should be accommodated or explicitly left ungraded.
   - Class: correctness-in-normal-use (basis: A read-only Node probe executed the new case and judge extracted from the checked-out source against a four-neighbour prefetch model. Observed abortedReads contained 1 through 7, liveReads contained 12, and the judge rejected abortedReads. All loads began after the reading step, so the contract's existing read-ahead exemption does not apply.)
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
