---
bornAs: x2tuumx
kind: story
size: 2
status: open
scope: ["we:scripts/lib/lane-borrowers.mjs", "we:scripts/lib/__tests__/lane-borrowers.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# The lane borrower check must also find a bare store in a pool folder or directly inside a checkout, and stop at a worktree registration without its gitdir file

The red team on web-everything/web-everything#7939 (head bd516596f) confirmed one gap at the round cap, and an independent judge ruled it a follow-up: `we:scripts/lib/lane-borrowers.mjs` misses a bare store that borrows git objects from a lane when it lies in a pool folder (line 267) or directly inside a checkout (line 240), because such a store has HEAD and objects but no .git child. No tool of ours makes this layout today, and main has no borrower check at all before #7939, so this is not a regression.

Second case, confirmed on the same head and ruled a follow-up too: a linked worktree outside the scanned places whose registration in the lane's `.git/worktrees/<id>/` has lost only its `gitdir` file is skipped without a word (line 251), so the lane counts as free. No tool of ours is known to leave this state, and git itself treats such a registration as dead. The check must fail closed here, as it already does for an empty `gitdir` file.

Condition: land this before the scheduled lane trim goes back on (2027-01-04 at the earliest). If it has not landed by then, trim goes on only after a fresh listing shows both: (a) no bare store with an `objects/info/alternates` file in the pool folders, the workspace folder or directly inside a checkout there; (b) no folder below any lane's `.git/worktrees/` without a `gitdir` file. The same listing is needed before a lane is removed by hand. It is due at once if any tool starts to make such a store, or to leave such a registration.

Smallest edit: add `const bareStore = (path) => there(join(path, 'HEAD')) && there(join(path, 'objects'));` next to `there`; at line 267 also look when `entry.name !== '.git' && bareStore(path)` (without the name test a daemon clone's own .git folder is reported as a second borrower); at line 240 add `|| bareStore(path)`.

At line 251, replace `if (text === undefined) continue;` with:

```js
if (text === undefined) {
  const entry = there(join(admin, name));
  if (entry && !entry.isFile()) throw new Error('a worktree registration without its gitdir file; inspect it before retrying');
  continue; // gone since it was listed, or a stray file
}
```

In the "Not seen" list at the top of the file, add: a linked worktree outside the known places that was moved by hand, so that its registration still names the old place.

Acceptance: a new test in `we:scripts/lib/__tests__/lane-borrowers.test.mjs`, under "where it looks", puts such a store in a pool folder, next to the pools and directly inside a checkout. It fails before the edit and finds all three stores after it. The test "in the daemons' clones inside the pool folders" stays green.

A second new test, under "in doubt there is no answer". Red before the edit, green after:

```js
it("a worktree in the lane's own list without its gitdir file; a stray file there is no doubt", () => {
  const admin = join(lane, '.git', 'worktrees');
  put(join(admin, '.DS_Store'));
  expect(look().ok).toBe(true);
  put(join(admin, 'w', 'HEAD'), 'ref: refs/heads/x\n');
  put(join(admin, 'w', 'commondir'), '../..\n');
  put(join(base, 'elsewhere', '.git'), `gitdir: ${join(admin, 'w')}\n`);
  doubt('registration without its gitdir file');
});
```

## Acceptance

- [A1] **Executable** — `npx vitest run we:scripts/lib/__tests__/lane-borrowers.test.mjs` with the two new tests described above (the bare store in three places, and the registration without its gitdir file): red before the edit, green after.

## Non-goals

- [N1] No change to how deep the check looks, to review folders (found already), or to what remove and trim do with a borrower. The one exception is the missing `gitdir` file: it now keeps every lane.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — n/a: the check reads folder and file names only.
2. **Truncated reads** — unchanged: what cannot be read keeps every lane.
3. **Shared state files** — n/a: the check writes nothing.
4. **Fail closed** — a store that cannot be read counts as a borrower, as today.
5. **Identity scoping** — n/a: no identity is involved.
6. **State over time** — n/a: each look reads the disk anew; remove and trim look twice, as today.
7. **Who wrote it** — n/a: the owner of a store does not matter; any borrower keeps the lane.
