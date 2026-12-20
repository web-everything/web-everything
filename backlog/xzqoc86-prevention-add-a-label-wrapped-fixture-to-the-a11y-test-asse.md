---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:plugs/webvalidation/ValidityMergeField.ts", "we:plugs/webvalidation/__tests__/ValidityMergeField.a11y.test.ts", "we:plugs/webvalidation/__tests__/ValidityMergeField.test.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Prevention — Add a label-wrapped fixture to the a11y test asserting label text is unchanged while invalid, and insert a… (from frontier-ui/frontierui#66 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:plugs/webvalidation/ValidityMergeField.ts:317` — Add a label-wrapped fixture to the a11y test asserting label text is unchanged while invalid, and insert after `control.closest('label') ?? control`. Longer term, a shared accessibility fixture matrix (bare, label-wrapped, label[for]) for form plugs.
2. `we:plugs/webvalidation/ValidityMergeField.ts:74` — A swap test with a native failure that asserts the replacement reflects its own ValidityState.
3. `we:plugs/webvalidation/ValidityMergeField.ts:309` — A test that appends the author message after connect, plus marking generated spans so an author element replaces them.
4. `we:plugs/webvalidation/__tests__/ValidityMergeField.a11y.test.ts:135` — Add a case where the author's aria-describedby already contains the author message id, then disconnect or swap and assert the id remains.
5. `we:plugs/webvalidation/ValidityMergeField.ts:377` — A test that swaps the control, calls setSource with no await and asserts ARIA on the replacement; and one that mutates children after disconnect and asserts nothing is written.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#66@f7a8bf7d9d044f41e9822c765bbb3fb847afe924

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
