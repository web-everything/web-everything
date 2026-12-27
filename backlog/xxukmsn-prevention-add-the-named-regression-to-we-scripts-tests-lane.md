---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/lane-salvage.mjs", "we:scripts/lane-pool.mjs", "we:scripts/lib/lane-git-hardening.mjs", "we:scripts/lib/__tests__/lane-salvage.test.mjs", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/lib/__tests__/lane-git-hardening.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add the named regression to we:scripts/__tests__/lane-pool-reclaim.test.mjs, asserting that a rem… (from web-everything/web-everything#8112 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#8112's review (reviewed head `de9dc84631cea2f116b31554670e99a9f95ea383`) to prevention-outstanding by naming a guard neither captured nor filed:

1. `we:scripts/lib/lane-salvage.mjs:1240` — Add the named regression to we:scripts/__tests__/lane-pool-reclaim.test.mjs, asserting that a remote-tracking-only commit survives either in the retained clone or by restoration from the saved bundle, and run it in the deletion-preservation gate.
2. `we:scripts/lane-pool.mjs:5705` — Add 'trim removes nothing when its first origin query fails during the final check' to we:scripts/__tests__/lane-pool-reclaim.test.mjs, using a deterministic between-pass fixture and asserting that every selected lane remains.
3. `we:scripts/lane-pool.mjs:6021` — Add 'trim asks origin only when needed and at most once per run' to we:scripts/__tests__/lane-pool-reclaim.test.mjs, asserting zero ls-remote calls for clean lanes and exactly one across multiple lanes requiring live proof.
4. `we:scripts/lib/lane-salvage.mjs:1495` — Add a row for a tag on a tag to 'annotated tags survive deletion byte for byte'. Then either follow each tag's `object` line until it is no longer a tag and save every link, or refuse a tag whose direct target is a tag.
5. `we:scripts/lane-pool.mjs:5712` — In we:lane-pool-trim.test.mjs, use the existing LANE_POOL_TRIM_TEST_BARRIER to add mid-run cases that create a hiding setting, an empty ref file and a stopped operation after the 'evaluated' barrier, and expect the lane to be kept.
6. `we:scripts/lib/lane-salvage.mjs:1323` — Add two rows to 'trim and an earlier save': WE_LANE_SALVAGE_DIR inside the lane, and a bundle whose pack lacks an object that the borrowed store still has. Both must keep the lane.
7. `we:scripts/lib/lane-salvage.mjs:412` — Add rows to 'trim keeps %s of a linked worktree whose folder is gone' for a record that has only MERGE_AUTOSTASH, and one that has only a file under its own refs folder.
8. `we:scripts/lib/lane-git-hardening.mjs:389` — Reverse the test: flag core.fileMode unless the value is true, yes, on or 1. Add a unit table of git's boolean spellings for hidingLaneSettings.
9. `we:scripts/lane-pool.mjs:2742` — Use `listing ?? after` for the hiding check, and add a refresh-heal test with a git stand-in that fails only the first settings listing in a lane that has core.excludesFile set.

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
