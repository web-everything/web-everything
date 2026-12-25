---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/record-table.njk", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a page-owned redraw fixture and run the named focus-restoration regression test in CI, includ… (from web-everything/web-everything#8018 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/record-table.njk:42` — Add a page-owned redraw fixture and run the named focus-restoration regression test in CI, including another actionable control that must not receive focus.
2. `we:src/_includes/block-descriptions/record-table.njk:22` — Add `newestSaidUnreadable: false` to `name/newest-hidden-is-said`, a series case with a hidden non-number reading, and `whyNot: ['hidden', ...]` to the two unsplit cases, each with a faulty sample. For the class: a rule-to-case table for the shared RV rules, checked by a test the way the RC-12 to RC-19 table is.
3. `we:conformance-vectors/record-list.vectors.ts:84` — Add link-object twins of `mail-address-is-no-link` and `data-address-is-no-link` to the lines of 'blocks script addresses only' and 'leaves a refused address clickable', plus a test that each refused-scheme case exists for both `action-href` and `actionLink`.
4. `we:src/_includes/block-descriptions/record-table.njk:42` — File a page-level test on a real page that replaces Record List rows: remove or refuse the focused link and assert that the active element is the list or that record's own row. For the class: a check that each 'No case yet' line in a harness contract names a backlog item.
5. `we:src/_includes/block-descriptions/record-table.njk:42` — Add a host-level focus regression test and a deterministic standards gate requiring newly changed behavioral guarantees to reference a named executable test, including guarantees owned by the page.
6. `we:src/_includes/block-descriptions/record-table.njk:42` — Add a page integration test for this focus transition and a deterministic coverage-manifest gate requiring each new normative behavioral rule to reference a named test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8018@125cfc4a83f08c4429ad36aea59258b384d7ec19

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
