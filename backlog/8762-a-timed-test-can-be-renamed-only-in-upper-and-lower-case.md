---
bornAs: xrmggzp
kind: story
size: 2
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-25"
tags: [testing]
---

# A timed test can be renamed only in upper and lower case

In we:scripts/ci/__tests__/shard-assign.test.mjs, `removedTestProblems` refuses the removal line of a rename that only changes upper and lower case, because `existsInAnyCase` finds the new file. Raised by the red team on web-everything/web-everything PR #7975 (2026-12-25). It fails safe: the build is red and no test is lost. Until this lands, use another name.

## Acceptance

- [A1] **Executable** — A line passes when `replacedBy` differs from the old path only in case, a blocking suite finds it, and the folder listing holds no entry with the exact old spelling. Test `accepts a case-only rename to a discovered replacement`.
- [A2] **Executable** — The line stays refused when the exact old spelling is still listed, also beside the new file and when no suite finds the old one, and when `replacedBy` is null, is the old path itself or is not discovered. Test `refuses a case-only line while the old file is still there`. Use a made-up folder listing, so that macOS and Linux both test two names that differ only in case.

## Non-goals

- [N1] Any other rule for removal lines, and tests that no suite runs (#8760).

## Edge cases this change must handle

1. **Untrusted text** — Paths in we:scripts/ci/removed-tests.json are compared as text only.
2. **Truncated reads** — A folder that can't be listed counts as "the file may still be there": refused.
3. **Shared state files** — n/a: the test only reads.
4. **Fail closed** — Every doubt keeps the line refused.
5. **Identity scoping** — Exact spelling decides whether the old file is there; case is ignored only to recognise the rename.
6. **State over time** — After the bot retires the old timing, the line is no longer needed and the present rules apply.
7. **Who wrote it** — n/a: the author of a line has no special right.
