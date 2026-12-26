---
bornAs: xc5d9le
kind: story
size: 2
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-25"
tags: ["testing", "ci"]
---

# The via check ignores import lines inside template strings

In we:scripts/ci/__tests__/shard-assign.test.mjs (arrives with web-everything#8047) an entry in NOT_RUN may name a via file, which must be run by a suite and import the entry's file. imports() drops comments but not multi-line template strings, so an import line written there as an example counts as a real import and a via entry can hold although the file is not imported. Source: review of web-everything#8047.

## Acceptance

- [A1] **Executable**: a fixture whose wrapper holds the import line only inside a multi-line template string turns the check in we:scripts/ci/__tests__/shard-assign.test.mjs red.
- [A2] **Executable**: real static imports and re-exports, also written over several lines, still count.
- [A3] A removed test that is still reachable through a tracked link to its folder is noticed (no such case today).
- [A4] A test case written after another statement on the same line is recognised.

## Non-goals

- [N1] Changing which suites run the tests.

## Edge cases this change must handle

1. **Untrusted text**: test sources are read as text, never run by this check.
2. **Truncated reads**: a file that cannot be read turns the check red.
3. **Shared state files**: n/a: none.
4. **Fail closed**: an import the check cannot judge does not count, so the entry is red.
5. **Identity scoping**: n/a: none.
6. **State over time**: n/a: none.
7. **Who wrote it**: the same rule for every author.

Checked 2026-12-25 after web-everything#8047: A1 has a named test ("rejects apparent imports in %s", case "multiline template", in `we:scripts/ci/__tests__/shard-assign.test.mjs`). Left: A2 (only side-effect imports count now, so re-exports and imports with bindings do not; the point needs rewording or a test), A3 and A4 (no test shows either as met).
