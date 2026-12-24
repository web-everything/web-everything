---
bornAs: x2tuumx
kind: story
size: 2
status: open
scope: ["we:scripts/lib/lane-borrowers.mjs", "we:scripts/lib/__tests__/lane-borrowers.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# The lane borrower check must also find a bare store in a pool folder or directly inside a checkout

The red team on web-everything/web-everything#7939 (head bd516596f) confirmed one gap at the round cap, and an independent judge ruled it a follow-up: `we:scripts/lib/lane-borrowers.mjs` misses a bare store that borrows git objects from a lane when it lies in a pool folder (line 267) or directly inside a checkout (line 240), because such a store has HEAD and objects but no .git child. No tool of ours makes this layout today, and main has no borrower check at all before #7939, so this is not a regression.

Condition: land this before the scheduled lane trim goes back on (2027-01-04). If it has not landed by then, trim goes on only after a fresh listing shows no bare store with an `objects/info/alternates` file in the pool folders, the workspace folder or directly inside a checkout there. It is due at once if any tool starts to make such a store in those places.

Smallest edit: add `const bareStore = (path) => there(join(path, 'HEAD')) && there(join(path, 'objects'));` next to `there`; at line 267 also look when `entry.name !== '.git' && bareStore(path)` (without the name test a daemon clone's own .git folder is reported as a second borrower); at line 240 add `|| bareStore(path)`.

Acceptance: a new test in `we:scripts/lib/__tests__/lane-borrowers.test.mjs`, under "where it looks", puts such a store in a pool folder, next to the pools and directly inside a checkout. It fails before the edit and finds all three stores after it. The test "in the daemons' clones inside the pool folders" stays green.

## Acceptance

- [A1] **Executable** — `npx vitest run we:scripts/lib/__tests__/lane-borrowers.test.mjs` with the new test described above: red before the edit, green after.

## Non-goals

- [N1] No change to how deep the check looks, to review folders (found already), or to what remove and trim do with a borrower.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — n/a: the check reads folder and file names only.
2. **Truncated reads** — unchanged: what cannot be read keeps every lane.
3. **Shared state files** — n/a: the check writes nothing.
4. **Fail closed** — a store that cannot be read counts as a borrower, as today.
5. **Identity scoping** — n/a: no identity is involved.
6. **State over time** — n/a: each look reads the disk anew; remove and trim look twice, as today.
7. **Who wrote it** — n/a: the owner of a store does not matter; any borrower keeps the lane.
