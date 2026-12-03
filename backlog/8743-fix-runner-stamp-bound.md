---
bornAs: xyp7gjh
kind: task
status: open
scope: ["we:scripts/conveyor/fix-dispatch-claim.mjs", "we:scripts/conveyor/reconcile-fix-dispatch.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# FIX-RUNNER-STAMP-BOUND: bound a runner stamp with no recorded start and test the live-runner reader

From the #7772 review at 9479d037 (2026-12-02 20:30 ET). Blocking exception to the quiet-host rule: an open review needs this card's ref. F1 we:scripts/conveyor/fix-dispatch-claim.mjs:190: the identity check passes no startedBy, so a runner stamp whose start time and command line were never recorded, plus a reused pid, reads as live forever; that PR then gets no fix runs (fails closed: a stall, not a double dispatch; main had the same gap, bounded by the 4h ceiling plus TTL; 0 of 186 live claims carry a stamp). Do NOT use startedBy=claimedAt (a re-acquired claim keeps its old claimedAt, so live runners would be released and double dispatched); add a runnerStampedAt field and bound on it. F2 we:scripts/conveyor/reconcile-fix-dispatch.mjs:1772: the default live-runner reader is off under test; add a test with it on. Item 581 keeps we:scripts/conveyor/reconcile-fix-dispatch.mjs:531. Not security, not merge-path.

## Acceptance

- [A1] **Executable** — a new test in the fix-dispatch-claim tests: a claim carrying a runner stamp with no recorded start time or command line and a reused live pid is released once `runnerStampedAt` is older than the bound; it fails before this change (the stamp reads as live forever) and passes after.
- [A2] **Executable** — a re-acquired claim keeps a live runner (its fresh `runnerStampedAt` is used, never the old `claimedAt`); no double dispatch in a test that re-acquires a claim while its runner is alive.
- [A3] **Executable** — a test in the reconcile-fix-dispatch tests runs with the default live-runner reader turned on (not stubbed off) and checks a live runner is seen as live and a dead one is not.

## Non-goals

- [N1] Does not change the 4h ceiling or the claim TTL; does not touch the line-531 finding (item 581 owns it).

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — n/a: claim files are written by our own dispatcher; a malformed `runnerStampedAt` is treated as missing.
2. **Truncated reads** — a claim file that fails to parse is not read as a live runner; the existing claim-read error path applies.
3. **Shared state files** — `runnerStampedAt` is written in the same atomic claim write as the stamp; no new file.
4. **Fail closed** — a missing or invalid `runnerStampedAt` is bounded by the existing ceiling plus TTL, never read as live forever and never released early.
5. **Identity scoping** — the bound applies per claim (per PR); a reused pid alone never proves liveness without a recorded start.
6. **State over time** — old claims with no `runnerStampedAt` (0 of 186 live claims carry a stamp today) keep the current ceiling-plus-TTL behaviour.
7. **Who wrote it** — only the fix dispatcher writes `runnerStampedAt`; it is set when the runner stamp is written, not copied from `claimedAt`.
