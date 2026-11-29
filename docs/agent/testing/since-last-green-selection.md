## Since-last-green selection

### Full-delta fallback for branch-local deletions

**Contract.** This applies only when a since-last-green delta resolves to `full`.
The existing `blocked` fallback and saturated-host behaviour remain unchanged.
`resolveDefaultGate` uses the whole-PR resolution only when
`deltaFullOnlyFromBranchLocalDeletions({ delta, base, runGit, fileExists })` returns
`ok`, the whole-PR decision is `shrink`, and its `changedFiles` is an array
containing none of the forcing paths. Otherwise it retains the delta's full
resolution. Whole-PR `full`, `blocked` and `card-only-skip` results do not qualify;
the earlier whole-PR card-only check still applies.

The predicate is pure over injected ports and returns `{ ok: true, paths,
mergeBase }` or `{ ok: false, reason }`. Throws refuse. Acceptance requires:

- A `full` delta with an empty `triggerFiles` array.
- Between 1 and `MAX_RELATED_TARGETS` (300) deleted source paths in a dense
  array: every index must be an own property holding a string.
- Every path matches
  `/^[A-Za-z0-9_@+][A-Za-z0-9._@+-]*(?:\/[A-Za-z0-9_@+][A-Za-z0-9._@+-]*)*$/`.
  Segments cannot start with `-` or `.`, and whitespace, control characters,
  backslashes, colons, empty segments and non-ASCII characters refuse.
- `pinnedMergeBase({ base, runGit })` returns a lowercase 40-hex SHA, and
  `String(runGit(['ls-tree', '-z', '--full-tree', '--name-only', mergeBase,
  '--', ...paths]))` is exactly `''`. Any non-empty output refuses.
- An injected `fileExists` function returns exactly `false` for every path.
  Both production call sites check paths relative to the verified repo root.
- A separate `git diff --name-only --no-renames --diff-filter=D <mergeBase> --`
  returns exactly the empty string. Any deletion (including a rename's old main
  path), missing output, or failed read retains the full delta gate.

The disk check catches ignored or untracked recreations. The separate whole-PR
membership check catches forcing paths even when the disk port reports absence.
A main-file deletion, R100 rename, rename-copy deletion, mixed deletions or a config trigger
therefore retains the full suite. Missing, unreadable or ambiguous evidence
cannot authorize narrowing; retain the full delta and use an explicit
affected-test gate or CI when broader verification is impractical. Oversized
deleted-path arrays refuse before any tree probe.

The returned command and selection equal `verify.selection: pr` for the same
tree, including bounded graph selection. Only `decision.selectionMode` differs:

```js
{ mode: 'pr', base: greenSha, deltaFull: true,
  reason: `fallback — the delta since ${green8} needs the full suite only for source file(s) added and deleted inside this PR (${shown}; absent in merge-base tree ${mb8} and in the worktree) — whole-PR selection against ${base}` }
```

`shown` lists at most five paths joined by `, `, followed by ` (+N more)` when
needed. The `fallback` prefix also lets a dispatched child recognize the stamped
default without a redundant whole-PR resolve. This selection does not provide
full-suite coverage; CI remains the exhaustive authority.

**Rule.** A full since-last-green delta whose only forcing paths are allow-listed
JS/TS source files absent from the merge-base tree, from disk, and from the
whole-PR changed set uses the whole-PR related selection when that selection is a
shrink, and explicit-gate refusal stays as strict as for a full default; every
other full delta keeps the full suite.

**Explicit overrides.** `explicitOverrideNeedsAffectedTests(decision)` is true
when the decision is `blocked`, `full`, or has `selectionMode.deltaFull === true`,
and its `changedFiles` is a non-empty array. Request and dispatched-child paths
then refuse arbitrary `--gate` overrides, judged on the whole-PR changed files.
A refused child records a terminal red marker with exit code 3 and
`redCause: 'refused'`; a refused request emits without writing a marker.

**Held cards (outside this slice).**

1. The saturated `blocked` fallback and `localChangedSet` retain Git's default
   rename detection. The full-delta narrowing proof independently disables it;
   changing the shared inventory still needs a separate audit of all callers.
2. Config triggers modified and then restored do not qualify for this fallback.
3. Pre-existing `matchRequestedDefaultGate` handling can recognize a whole-PR
   command after re-resolving a genuine full delta, bypassing override refusal.
4. A genuine full run still needs an adequate ceiling budget.
