---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/lane-salvage.mjs", "we:scripts/lane-pool.mjs", "we:scripts/lib/pool-leftovers.mjs", "we:scripts/lib/salvage-index.mjs", "we:backlog/8776-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md", "we:scripts/lib/__tests__/lane-salvage.test.mjs", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/lib/__tests__/pool-leftovers.test.mjs", "we:scripts/lib/__tests__/salvage-index.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add a deterministic sweep regression test with HEAD on main, a unique commit reachable only throu… (from web-everything/web-everything#8112 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#8112's review (reviewed head `6487e7760bbb530e7ccaa3c43f59ffcc1af1d679`) to prevention-outstanding by naming a guard neither captured nor filed:

1. `we:scripts/lib/lane-salvage.mjs:1240` — Add a deterministic sweep regression test with HEAD on main, a unique commit reachable only through a stale remote-tracking ref, and an assertion that deletion either refuses or produces a restorable bundle containing it; this guard needs a backlog filing.
2. `we:scripts/lane-pool.mjs:5769` — Extend the annotated-tag follow-up already mentioned on card 8776 with a required regression test asserting that trim retains or durably saves the annotation; the concrete test gate is not captured in the supplied material.
3. `we:scripts/lane-pool.mjs:6016` — Add a deterministic Git shim counter asserting zero origin queries for locally proven lanes and exactly one across multiple lanes needing remote evidence; file this missing coverage guard.
4. `we:scripts/lib/pool-leftovers.mjs:119` — Call hidingLaneSettings inside refuseUnsavable so every save refuses such a clone, and run the existing HIDING table against the sweep as well.
5. `we:scripts/lane-pool.mjs:5756` — Apply the own-refs check to every worktree record, live or gone, and add a row 'a commit under a ref of a linked worktree' to the 'trim leaves a lane that holds %s' table and to the sweep's table.
6. `we:scripts/lib/lane-salvage.mjs:412` — Put MERGE_AUTOSTASH in OPERATION_STATE and drive one test table from that list for the lane, a live worktree and a gone worktree.
7. `we:scripts/lane-pool.mjs:2740` — Check hidingLaneSettings on `listing ?? after`, and add a unit test in which the first listing fails and the second succeeds.
8. `we:scripts/lane-pool.mjs:5712` — Use the existing LANE_POOL_TRIM_TEST_BARRIER helper to create each state after the 'evaluated' stage and assert that the lane is kept.
9. `we:scripts/lib/lane-salvage.mjs:412` — Add two rows to the gone-worktree table: a ref under the record's refs folder, and a MERGE_AUTOSTASH file.
10. `we:scripts/lane-pool.mjs:2594` — Add a pinned-reap row to the test 'writes no file in a lane whose filter setting cleaning cannot remove'.
11. `we:scripts/lib/salvage-index.mjs:118` — Add a case to we:salvage-index.test.mjs: an entry with tagText whose snapshots are on main returns null.
12. `we:backlog/8776-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md:24` — Name one test case per stated guarantee in A8, and have the card check flag an acceptance item whose sentences after the test name state further behaviour.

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
