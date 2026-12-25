---
bornAs: xhkm4rk
kind: story
size: 3
status: open
scope: ["we:scripts/lib/pr-merge-gate.mjs", "we:scripts/__tests__/pr-merge-gate.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Merge scan: count every way of writing a test case when one is deleted

The merge scan in we:scripts/lib/pr-merge-gate.mjs does not count some ways of writing a test case, so deleting such a case inside a test file is not held for a person. The forms are kept in the private review notes, not on this card. #2669 and #5945 are resolved. No patch before 2027-01-20: the old merge tools are frozen.

## Acceptance

- [A1] **Executable**: each form listed in the private review record, deleted alone from a test file, is held for a person.
- [A2] **Executable**: a changed line that only mentions one of them in a comment is not held.

## Non-goals

- [N1] Any change before 2027-01-20.

## Edge cases this change must handle

1. **Untrusted text**: the diff is data; it is matched, never run.
2. **Truncated reads**: a diff that cannot be read in full is held.
3. **Shared state files**: n/a: none.
4. **Fail closed**: an unrecognised test-case shape that the scan cannot judge is held.
5. **Identity scoping**: n/a: none.
6. **State over time**: n/a: none.
7. **Who wrote it**: the same rule for every author.
