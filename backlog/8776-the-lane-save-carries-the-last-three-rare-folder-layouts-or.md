---
bornAs: xf0xl9m
kind: story
size: 5
status: open
scope: ["we:scripts/lib/lane-salvage.mjs", "we:scripts/lane-pool.mjs", "we:scripts/lib/__tests__/lane-salvage-lost-work.test.mjs", "we:scripts/lib/pool-leftovers.mjs", "we:scripts/__tests__/lane-pool-trim.test.mjs", "we:scripts/lib/__tests__/pool-leftovers.test.mjs", "we:scripts/lib/lane-git-hardening.mjs", "we:scripts/lib/__tests__/lane-salvage-config.test.mjs", "we:scripts/__tests__/lane-pool-reclaim.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# The lane save carries the last three rare folder layouts, or refuses them by name

The lane save still misses work in three rare layouts: a sparse checkout, a folder that was moved and linked back, and a nested repository whose store is linked. Main misses them too.

## Acceptance

- [A1] **Executable** — `npx vitest run lane-salvage-lost-work` (we:scripts/lib/__tests__/lane-salvage-lost-work.test.mjs) has a case "carries or refuses the three rare layouts": for each of them the work is in the save, or the save refuses and names the folder. It fails before this item lands.
- [A2] The clean-up by we:scripts/lane-pool.mjs never counts such a lane as saved when its work isn't in the save. Test case "does not reset a lane with a rare layout whose work is not saved" (we:scripts/lib/__tests__/lane-salvage-lost-work.test.mjs).
- [A3] A lane without these layouts is saved as before, with no new refusal. Test case "saves an ordinary lane with no new refusal" (same file).
- [A4] **Executable** — `npx vitest run lane-pool-trim` (we:scripts/__tests__/lane-pool-trim.test.mjs): lane trim accounts for every repository inside a clone before it deletes the clone, and keeps a lane whose settings point git at another folder. Test cases "keeps a lane that holds a repository of its own, also in an ignored folder" and "keeps a lane whose settings point git at another folder". Both fail before this item lands.
- [A5] **Executable** — `npx vitest run pool-leftovers` (we:scripts/lib/__tests__/pool-leftovers.test.mjs): the leftovers sweep does the same for a clone it would delete. Test case "keeps a clone when a repository inside it is not accounted for".
- [A12] **Executable** — `npx vitest run lane-pool-reclaim` (we:scripts/__tests__/lane-pool-reclaim.test.mjs): the save also looks at the settings of the clone it saves. Test case "the sweep keeps a clone whose own settings hide work". It fails before this item lands.
- [A6] The same reading rule for the remaining lane reads, also in a repository held inside a lane. Test case "every read of a lane follows the same rule, also in a repository held inside it" (we:scripts/__tests__/lane-pool-reclaim.test.mjs).
- [A7] **Executable** — `npx vitest run lane-salvage-config lane-pool-trim`: tests hold what web-everything#8068 added. In we:scripts/lib/__tests__/lane-salvage-config.test.mjs "refuses a clone whose settings cannot be read" and "refuses a clone whose settings hold a name that is not valid UTF-8"; in we:scripts/__tests__/lane-pool-trim.test.mjs "the second look keeps a lane with content that status does not list". Each goes red when its line in we:scripts/lib/lane-git-hardening.mjs, we:scripts/lib/lane-salvage.mjs or we:scripts/lane-pool.mjs is taken out.
- [A8] **Executable** — `npx vitest run lane-salvage-lost-work` (we:scripts/lib/__tests__/lane-salvage-lost-work.test.mjs): a submodule's repository that is kept only in the clone's own git folder is accounted for, whether or not the index still names it. The save refuses and names it, unless its commits are proven saved elsewhere. Test case "refuses when a submodule's commits are only in the clone's git folder". It fails before this item lands. A submodule that was never fetched is saved as before.
- [A9] **Executable** — the same command: a copied nested repository whose object store, or a part of it, is a link to a place outside the copies is refused by name. Test case "refuses a copied nested repository whose objects are linked to a place outside the copy". It covers the whole store and its pack folder, and fails before this item lands.
- [A10] **Executable** — `npx vitest run lane-pool-reclaim` (we:scripts/__tests__/lane-pool-reclaim.test.mjs): lane trim also looks at the refs each linked worktree keeps of its own, at the commits under remote-tracking refs, at a first read of the settings that fails, which refuses the lane (test case "the clean-up refuses the lane when its first read of the settings fails"), and at whether origin lists an annotated tag; the leftovers sweep also saves what those refs name. Test cases "trim leaves a lane that holds a commit under a tracking ref of another remote" and "trim leaves a lane that holds a commit under a tracking ref of a branch origin no longer has". They fail before this item lands.
- [A11] **Executable** — `npx vitest run lane-salvage-failure` (we:scripts/lib/__tests__/lane-salvage-failure.test.mjs): a save reads the whole bundle back before it notes the checksum. Test case "refuses a save whose bundle is damaged while it is written". It fails before this item lands.

Also to weigh here: what a removal compares for the reflog, how it goes on when the save index cannot be read, and tighter tests for the two "writes no file" cases of reclaim and refresh.

## Non-goals

- [N1] Lanes that nobody cleans up: nothing is lost there, the files stay on disk.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — names of folders are data; nothing from a lane is run.
2. **Truncated reads** — a listing that can't be read whole refuses the save.
3. **Shared state files** — the save's own journal, as today.
4. **Fail closed** — a layout that can't be carried is refused by name.
5. **Identity scoping** — n/a: one user, saves are for the owner only.
6. **State over time** — a folder that changes during the save is saved again, as today.
7. **Who wrote it** — n/a: no authorship is read.

## Duplicate admission

web-everything#8068 makes the save refuse or carry what git's listing doesn't show; no card covers the three rare layouts that its last reading left, all of which main has as well.
