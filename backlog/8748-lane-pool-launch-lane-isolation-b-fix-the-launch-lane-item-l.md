---
bornAs: xpyx6wi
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

- [A1] **Executable** In we:scripts/__tests__/lane-pool-launch-lane-isolation.test.mjs: acquire with --item from a launch lane logs "not mapped: launch lane" and writes no registry entry; it never logs "mapped item(s)" for a map it did not write.
- [A2] **Executable** map and unmap run from a lane exit non-zero with a named refusal and leave the registry byte-identical.
- [A3] **Executable** Each registry skip prints its own named log line; one test per skip.
- [A4] **Executable** L11b: run from a lane in one pool, release a lane of another pool: released is 1, that lease file is gone, and the launching lane's registry snapshot is byte-identical (same shape as L11 at the test file's line 296 on bbdb6e7d).

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] No change to acquire or release behaviour beyond these refusals and logs.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — only ids passing the existing id filter are logged or mapped
2. **Truncated reads** — an unreadable registry gives a named skip log and no map write
3. **Shared state files** — registry writes come only from the primary, never from a lane
4. **Fail closed** — map or unmap from a lane: refuse, exit non-zero
5. **Identity scoping** — a lane maps only its own items; a launch lane says "not mapped: launch lane"
6. **State over time** — a stale map entry is dropped before a new map, and the skip is logged
7. **Who wrote it** — a registry entry names the lane that wrote it; a lane cannot write the primary's entries
