---
kind: story
size: 3
status: open
scope: ["we:scripts/lane-pool.mjs", "we:scripts/__tests__/lane-pool-launch-lane-isolation.test.mjs"]
dateOpened: "2026-12-06"
tags: []
---

# LANE-POOL-LAUNCH-LANE-ISOLATION.B: fix the launch-lane --item log, refuse map/unmap from a lane, log registry skips (lane-pool build audit)

Reinforce card for the LANE-POOL-LAUNCH-LANE-ISOLATION build audit (judged 2026-12-06). Build branch lane/lane-pool-launch-lane-isolation-1 @ bbdb6e7d, not on main; line cites are build-branch lines, and the test file is added by that build. Fix the --item log at we:scripts/lane-pool.mjs:3357 (say "not mapped: launch lane", or route the map to the primary). Add map and unmap refusals when run from a lane. Add a named log for each registry skip. Add the L11b cross-pool release test.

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
