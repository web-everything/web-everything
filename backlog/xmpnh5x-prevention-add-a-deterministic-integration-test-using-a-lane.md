---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/lane-salvage.mjs", "we:scripts/__tests__/lane-pool-reclaim.test.mjs", "we:scripts/lane-pool.mjs", "we:scripts/lib/salvage-index.mjs", "we:scripts/lib/__tests__/lane-salvage.test.mjs", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/lib/__tests__/salvage-index.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic integration test using a lane without alternates and a checksum-free bundle w… (from web-everything/web-everything#8112 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/lane-salvage.mjs` — Add a deterministic integration test using a lane without alternates and a checksum-free bundle whose prerequisites remain on origin, asserting that trim removes the safely saved lane.
2. `we:scripts/__tests__/lane-pool-reclaim.test.mjs` — Add a deterministic Git-shim integration test counting origin branch-list requests across multiple lanes and a clean-lane control.
3. `we:scripts/lane-pool.mjs:2740` — Set laneLocalRefusal to false when settingsUnreadable is set (refresh can match on settingsUnreadable), and extend the existing 'fails in every lane ... parks no lane and makes no new clone' test to run once per lane read that acquire makes after the claim, the settings listing included.
4. `we:scripts/lane-pool.mjs:2742` — Judge hiding settings on `listing ?? after`, and add a test in which the first listing fails once in a lane that has a hiding setting.
5. `we:scripts/lane-pool.mjs:5712` — A test using the existing LANE_POOL_TRIM_TEST_BARRIER that adds a stash, a tag and a stopped operation at the 'evaluated' stage and expects the lane to stay.
6. `we:scripts/lane-pool.mjs:2594` — Add a case with a hiding setting next to 'terminal pinned lease reaping resets only a lane without new work' in we:lane-pool-acquire-at-sha.test.mjs.
7. `we:scripts/lane-pool.mjs:799` — A case in we:lane-pool-siblings.test.mjs with a sibling that has a hiding setting, expecting its HEAD and files to be unchanged.
8. `we:scripts/lib/lane-salvage.mjs:1338` — Add a row 'the bundle lies inside the lane' to the 'keeps the lane when %s' table, with and without a checksum.
9. `we:scripts/lib/lane-salvage.mjs:412` — Add rows for a refs/worktree ref and a MERGE_AUTOSTASH file to the 'linked worktree whose folder is gone' table.
10. `we:scripts/lib/salvage-index.mjs:118` — Assert isSalvageLanded(row) is null in the test 'the sweep keeps the text of an annotated tag', as lane-salvage-config does for stagedContent.
11. `we:scripts/__tests__/lane-pool-reclaim.test.mjs` — Add deterministic tests using a counting Git shim: assert zero origin queries when local evidence suffices and exactly one when multiple lanes require remote evidence.
12. `we:scripts/__tests__/lane-pool-reclaim.test.mjs` — Add a deterministic Git-shim test that counts ls-remote calls: assert zero for locally proven lanes and exactly one for several lanes requiring remote evidence, including a failed response.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8112@5785305b4b9a4d536ce0b9834feade683fd632f9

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
