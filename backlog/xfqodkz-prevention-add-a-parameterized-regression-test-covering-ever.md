---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/lane-salvage.mjs", "we:scripts/lane-pool.mjs", "we:scripts/lib/lane-git-hardening.mjs", "we:scripts/lib/salvage-index.mjs", "we:scripts/lib/__tests__/lane-salvage.test.mjs", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/lib/__tests__/lane-git-hardening.test.mjs", "we:scripts/lib/__tests__/salvage-index.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add a parameterized regression test covering every ref namespace, including a remote-tracking ref… (from web-everything/web-everything#8112 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#8112's review (reviewed head `6487e7760bbb530e7ccaa3c43f59ffcc1af1d679`) to prevention-outstanding by naming a guard neither captured nor filed:

1. `we:scripts/lib/lane-salvage.mjs:1241` — Add a parameterized regression test covering every ref namespace, including a remote-tracking ref whose branch has disappeared, and assert restoration of its unique commit after sweeping.
2. `we:scripts/lane-pool.mjs:5709` — Add a deterministic test named 'trim removes nothing when its first origin query fails during revalidation', asserting that all candidate directories remain.
3. `we:scripts/lane-pool.mjs:6017` — Add named tests asserting zero origin queries for locally provable lanes and exactly one across multiple lanes requiring remote evidence, including revalidation.
4. `we:scripts/lib/lane-salvage.mjs:1345` — Add a parameterized regression test for checksummed and checksum-free bundles located inside the lane, asserting that trim retains the lane.
5. `we:scripts/lib/lane-salvage.mjs:409` — Add a test 'trim keeps a staged edit of a gone worktree whose path another clone now uses' to we:lane-pool-reclaim.test.mjs, and count a record as present only when the .git file at its path points back to that record, using one shared helper with savedElsewhere.
6. `we:scripts/lib/lane-git-hardening.mjs:387` — Add a unit test that every non-sparse, non-line-ending key in LANE_MASKING_KEYS is also reported by hidingLaneSettings, or derive both from one table. Running trim's status reads under withHonestReportingPins would also close it.
7. `we:scripts/lib/lane-salvage.mjs:412` — Add two rows to the existing it.each 'trim keeps %s of a linked worktree whose folder is gone': one with MERGE_AUTOSTASH and one with a ref under refs/worktree/.
8. `we:scripts/lane-pool.mjs:5712` — Use the existing LANE_POOL_TRIM_TEST_BARRIER to start a rebase after the 'evaluated' stage and expect the lane to be kept, and count ls-remote calls through a git shim across a run with several lanes that need origin.
9. `we:scripts/lane-pool.mjs:6364` — Reuse the config.lock setup from we:lane-pool-refresh-heal.test.mjs for reclaim, reclaim --salvage and a pinned reap, asserting that the marker file is absent and that the refusal text is the filter one. Card 8776 mentions tighter tests for reclaim and refresh only as something 'to weigh', and names neither the salvage nor the reap site.
10. `we:scripts/lib/salvage-index.mjs:118` — Add a case to we:salvage-index.test.mjs: a record whose refs have all landed and that has tagText returns null, next to the equivalent case for stagedContent.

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
