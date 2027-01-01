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

- [A1] **Executable** — we:scripts/__tests__/lane-pool-reclaim.test.mjs: the tables "reclaim refuses: %s" and "the sweep refuses: %s" cover the sparse checkout, moved-and-linked folder and linked nested-store layouts. Each refuses and names what is not carried.
- [A2] The clean-up by we:scripts/lane-pool.mjs never counts such a lane as saved when its work isn't in the save. Test case template "reclaim refuses: %s" (we:scripts/__tests__/lane-pool-reclaim.test.mjs) asserts the files stay.
- [A3] A lane without these layouts is saved as before, with no new refusal. Test case templates "the sweep goes through: %s" and "reclaim goes through: %s" (we:scripts/__tests__/lane-pool-reclaim.test.mjs).
- [A4] **Executable** — we:scripts/__tests__/lane-pool-reclaim.test.mjs: trim accounts for every repository inside a clone and keeps settings that point git elsewhere. Test case "trim keeps a lane with a repository of its own inside, also in an ignored folder" and template "trim leaves a lane set up with %s", row "a work tree elsewhere".
- [A5] The leftovers sweep does the same for a clone it would delete. Test case template "the sweep refuses: %s" (we:scripts/__tests__/lane-pool-reclaim.test.mjs), including the nested repository with a linked object folder.
- [A12] **Executable** — `npx vitest run lane-pool-reclaim` (we:scripts/__tests__/lane-pool-reclaim.test.mjs): the save also looks at the settings of the clone it saves. Test case "the sweep keeps a clone whose own settings hide work". It fails before this item lands.
- [A6] The same reading rule for the remaining lane reads, also in a repository held inside a lane. Test case template "the whole of a %s follows the same rule, also in a repository held inside the lane" (we:scripts/__tests__/lane-pool-reclaim.test.mjs).
- [A7] **Still owed before closure:** direct save regressions for unreadable settings and a setting name that is not valid UTF-8, plus a trim regression for hidden content introduced at the second look. The earlier versions of this card named cases that do not exist. Existing coverage includes "refuses the save and repeats nothing from them: %s" in we:scripts/lib/__tests__/lane-salvage-hardening.test.mjs and "a lane that gains real work mid-run (no lease) is re-checked and kept, with no trim lease left behind" in we:scripts/__tests__/lane-pool-trim.test.mjs; these do not substitute for the three missing cases.
- [A8] **Executable** — `npx vitest run lane-salvage-lost-work` (we:scripts/lib/__tests__/lane-salvage-lost-work.test.mjs): a submodule's repository that is kept only in the clone's own git folder is accounted for, whether or not the index still names it. The save refuses and names it, unless its commits are proven saved elsewhere. Test case "refuses when a submodule's commits are only in the clone's git folder". It fails before this item lands. A submodule that was never fetched is saved as before.
- [A9] **Executable** — the same command: test case template "refuses a copied nested repository whose objects are linked to a place outside the copy (%s)" covers the store, fanout folder, loose-object leaf, pack folder and pack file. "refuses an object link whose copied topology is unproven (%s)" covers absolute internal links, relative links within or across copies and intermediate absolute links; "refuses a linked nested worktree whose common store has a loose-object link" covers the separately copied common store. All object-store links are conservatively refused. "copies an ordinary nested repository independently of the source" verifies recovery after source deletion.
- [A10] **Executable** — we:scripts/__tests__/lane-pool-reclaim.test.mjs: trim accounts for tracking refs, worktree refs and annotated tags. Cases "trim leaves a lane that holds a commit under a tracking ref of another remote", "trim leaves a lane that holds a commit under a tracking ref of a branch origin no longer has" and template "trim keeps a tracking ref after origin rewrites %s to a %s commit" cover deleted and rewritten branches, including main and unknown remote tips. In we:scripts/__tests__/lane-pool-looked-at.test.mjs, "the clean-up refuses the lane when its first read of the settings fails" covers failed settings evidence. In we:scripts/lib/__tests__/lane-salvage-lost-work.test.mjs, "the sweep preserves a commit held only by a remote-tracking ref" restores from the saved bundle after removal, and "keeps a save whose prerequisite is only on a stale integration tracking ref" checks saved prerequisites against live origin tips.
- [A11] **Executable** — `npx vitest run lane-salvage-failure` (we:scripts/lib/__tests__/lane-salvage-failure.test.mjs): a save reads the whole bundle back before it notes the checksum. Test case "refuses a save whose bundle is damaged while it is written". It fails before this item lands.

Also to weigh here: what a removal compares for the reflog, how it goes on when the save index cannot be read, and tighter tests for the two "writes no file" cases of reclaim and refresh.

## Review prevention work

- Required regression template "%s keeps each kind of work held only in this lane" in we:scripts/__tests__/lane-pool-reclaim.test.mjs covers remove, remove --all and trim against file edits, unpushed commits, annotated tags and tracking-only commits. The removal helper requires work checks by default; only explicit --discard opts out. The existing daemon soak break we:scripts/conveyor/soak/breaks/linked-worktree-settings-guard.mjs pins both the default and the opt-out.
- **Owed before closing this card:** add a check:standards rule that resolves each quoted test case or case template in a closing card to the named test file, and fails on missing names. Cover missing files, missing cases and parameterized templates. This repair corrects the known stale references above; it does not claim that the general standards rule exists.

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
