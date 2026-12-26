---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/could-let-somebody-in.mjs", "we:scripts/lib/__tests__/could-let-somebody-in.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Follow the imports of Frontier UI's build tools in the deploy test

The web-everything deploy job builds two Frontier UI tools before it uses the deploy token. The list that says which changes get a red team names Frontier UI's files by hand. If one of those tools later imports a file from a folder that isn't on the list, a change to that file gets no red team. The trace of our own files exists; Frontier UI's half is missing. It goes with the split of build and deploy into two jobs.

## Acceptance

- [A1] **Executable** — the test "everything the deploy build loads from Frontier UI answers yes" starts at the `build:tools` entries of the checked out Frontier UI, follows their imports and fails when a loaded file answers no.
- [A2] **Executable** — the test "says so when Frontier UI is not checked out" shows that a missing checkout is reported and never counts as passed.

## Non-goals

- [N1] No change to which files the list names today, and no change to the deploy workflow itself.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — the files are only read as text; nothing from Frontier UI is run by the test.
2. **Truncated reads** — an import that can't be resolved fails the test and is named.
3. **Shared state files** — n/a: the test writes nothing.
4. **Fail closed** — an unreadable entry file or an empty list of entries fails the test.
5. **Identity scoping** — the trace stays inside the Frontier UI checkout; a path that leaves it fails the test.
6. **State over time** — the entries are read from Frontier UI's own build command, so a new tool is followed without a change here.
7. **Who wrote it** — n/a: no author is judged.
