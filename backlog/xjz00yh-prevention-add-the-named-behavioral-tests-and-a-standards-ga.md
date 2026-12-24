---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/rich-text-editor.njk", "we:src/_includes/project-webdirectives.njk", "we:src/_includes/block-descriptions/record-table.njk"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add the named behavioral tests and a standards gate requiring changed normative editor requiremen… (from web-everything/web-everything#7949 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/rich-text-editor.njk:41` — Add the named behavioral tests and a standards gate requiring changed normative editor requirements to map to executable assertions.
2. `we:src/_includes/project-webdirectives.njk:532` — Add a client upgrade conformance test and gate changes to this boundary on its requirement-to-test mapping.
3. `we:src/_includes/block-descriptions/record-table.njk:26` — Add visible-output assertions for both parts and require normative fallback changes to reference those tests.
4. `we:src/_includes/block-descriptions/record-table.njk:30` — Add interaction tests for these transitions and gate changes to restoration requirements on named observable assertions.
5. `we:src/_includes/block-descriptions/record-table.njk:25` — Add table-driven duration and numeric boundary assertions and link them from the standards requirement mapping.
6. `we:src/_includes/block-descriptions/record-table.njk:74` — Add a host fixture with explicitly identified internal lane keys and a deterministic assertion requiring their labels.
7. `we:src/_includes/block-descriptions/rich-text-editor.njk:41` — Add a rich-text-editor conformance vector suite covering paste, drop, command and setValue with a missing, failing or text-only sanitizer, asserting that nothing runs or loads, the exact `value`, and `valueUncleaned`. Add a check:standards rule that a block description with a security MUST names a vector id or an explicit 'not yet tested' marker.
8. `we:src/_includes/block-descriptions/rich-text-editor.njk:41` — Add a deterministic standards gate requiring changed behavioral guarantees to reference named conformance tests and their observable assertions.
9. `we:src/_includes/block-descriptions/record-table.njk:27` — Extend the standards gate with a rule-to-test mapping for changed RV and RN obligations, requiring observable assertions rather than generic test-plan entries.
10. `we:src/_includes/project-webdirectives.njk:532` — Require client-behavior guarantees to map to named client tests; have the standards gate reject server-only vectors as their sole coverage.
11. `we:src/_includes/block-descriptions/rich-text-editor.njk` — Add a deterministic standards gate requiring changed behavioral guarantees to reference named conformance tests and their observable assertions.
12. `we:src/_includes/block-descriptions/record-table.njk` — Require a machine-checked mapping from changed normative record-view rules to repository-qualified test cases and observable assertions.
13. `we:src/_includes/project-webdirectives.njk` — Add a deterministic standards gate requiring client-side guarantees to reference client tests rather than server golden-byte vectors.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7949@b30f8bfbfd69f29b3117f9a364ace2562e7ae798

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
