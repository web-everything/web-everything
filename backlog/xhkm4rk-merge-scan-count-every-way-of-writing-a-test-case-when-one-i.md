---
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

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
