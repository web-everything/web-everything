---
kind: task
status: open
scope: ["we:scripts/conveyor/fix-dispatch-claim.mjs", "we:scripts/conveyor/reconcile-fix-dispatch.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# FIX-RUNNER-STAMP-BOUND: bound a runner stamp with no recorded start and test the live-runner reader

From the #7772 review at 9479d037 (2026-12-02 20:30 ET). Blocking exception to the quiet-host rule: an open review needs this card's ref. F1 we:scripts/conveyor/fix-dispatch-claim.mjs:190: the identity check passes no startedBy, so a runner stamp whose start time and command line were never recorded, plus a reused pid, reads as live forever; that PR then gets no fix runs (fails closed: a stall, not a double dispatch; main had the same gap, bounded by the 4h ceiling plus TTL; 0 of 186 live claims carry a stamp). Do NOT use startedBy=claimedAt (a re-acquired claim keeps its old claimedAt, so live runners would be released and double dispatched); add a runnerStampedAt field and bound on it. F2 we:scripts/conveyor/reconcile-fix-dispatch.mjs:1772: the default live-runner reader is off under test; add a test with it on. Item 581 keeps we:scripts/conveyor/reconcile-fix-dispatch.mjs:531. Not security, not merge-path.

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
