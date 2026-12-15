---
bornAs: xvlij9x
kind: task
status: open
scope: ["we:scripts/lib/pr-merge-gate.mjs", "we:scripts/lib/__tests__/pr-merge-gate.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Test-gaming scan should see each, skipIf and runIf test openers

we:scripts/lib/pr-merge-gate.mjs scanTestTampering counts a test only when a quote follows it( or test( directly. So deleting an it.each([..])('..') or it.skipIf(..)('..') case passes the gate unflagged, adding a skipIf or runIf is not reported as a skip, and rewriting it( into it.each reads as a removed test (seen on PR 7855). Related: card 8674 covers matching parameterized replacements, not these unflagged removals and conditional skips.

## Acceptance

- [A1] **Executable** — `npm run test:unit -- <test-file>` on `we:scripts/lib/__tests__/pr-merge-gate.test.mjs`, with new cases that fail today: removing an `it.each([..])('..')` or `it.skipIf(..)('..')` case is reported as `tests-removed`, and adding a `skipIf` or `runIf` opener is reported as `test-skipped`.
- [A2] **Executable** — the same file shows that splitting one `it(` into two literal `it(` cases, or into an equivalent one-line `it.each`, is not reported as a removal, while a net removal still is.

## Non-goals

- [N1] Proving that parameterized rows cover the removed assertions (card 8674).

## Edge cases this change must handle

1. **Untrusted text** — Test names and diff text stay data; strings and comments are stripped before matching, as today.
2. **Truncated reads** — An incomplete hunk or unreadable diff keeps the existing `test-diff-unverified` finding.
3. **Shared state files** — n/a: the scan is a pure function over diff text.
4. **Fail closed** — An opener whose title cannot be located (a table split over lines) must not count as a replacement for a removed case.
5. **Identity scoping** — Openers are counted per changed test file, never netted across files.
6. **State over time** — Compare removed and added lines of one net diff; cover editing only the table rows of an existing `it.each`.
7. **Who wrote it** — n/a: the verdict comes from the diff, not from any author claim.
