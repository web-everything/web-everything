---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/lane-salvage.mjs", "we:scripts/lane-pool.mjs", "we:scripts/lib/__tests__/lane-salvage-lost-work.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# The lane save carries the last three rare folder layouts, or refuses them by name

The lane save still misses work in three rare layouts: a sparse checkout, a folder that was moved and linked back, and a nested repository whose store is linked. Main misses them too.

## Acceptance

- [A1] **Executable** — `npx vitest run lane-salvage-lost-work` (we:scripts/lib/__tests__/lane-salvage-lost-work.test.mjs) has a case "carries or refuses the three rare layouts": for each of them the work is in the save, or the save refuses and names the folder. It fails before this item lands.
- [A2] The clean-up by we:scripts/lane-pool.mjs never counts such a lane as saved when its work isn't in the save. Test case "does not reset a lane with a rare layout whose work is not saved" (we:scripts/lib/__tests__/lane-salvage-lost-work.test.mjs).
- [A3] A lane without these layouts is saved as before, with no new refusal. Test case "saves an ordinary lane with no new refusal" (same file).

Lane trim and the leftovers sweep should account for every repository inside a clone before they delete the clone.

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
