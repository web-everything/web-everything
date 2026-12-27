---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/notification.vectors.ts", "we:conformance-vectors/input-family.vectors.ts", "we:conformance-vectors/input-family-harness-contract.md", "we:conformance-vectors/notification-harness-contract.md", "we:src/_includes/block-descriptions/notification.njk", "we:src/_includes/block-descriptions/input-family.njk", "we:conformance-vectors/__tests__/input-family.vectors.test.ts", "we:conformance-vectors/__tests__/notification.vectors.test.mjs", "we:conformance-vectors/__tests__/input-family.vectors.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic coverage matrix requiring omitted, explicit-default, and invalid-value cases… (from web-everything/web-everything#8121 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/notification.vectors.ts:92` — Add a deterministic coverage matrix requiring omitted, explicit-default, and invalid-value cases for each documented default.
2. `we:conformance-vectors/input-family.vectors.ts:44` — Gate shared-rule coverage on a rule-by-component matrix, including property value types.
3. `we:conformance-vectors/input-family-harness-contract.md:160` — Add a deterministic rule-to-assertion gate requiring a named test for every explicit behavioral clause, including clauses currently marked not graded.
4. `we:conformance-vectors/notification-harness-contract.md:146` — Require named assertion coverage for each documented branch and for overlapping conditions governing the same timer.
5. `we:conformance-vectors/input-family-harness-contract.md:176` — Gate each visual requirement on a named browser assertion or recorded manual test with explicit pass criteria.
6. `we:src/_includes/block-descriptions/notification.njk:25` — Add a `check:standards` rule: each string setting or method argument that a block shows must be covered by a markup-is-text case or listed under 'Not graded' in the harness contract. For this block, extend `markup-is-text` with an action whose label holds markup.
7. `we:src/_includes/block-descriptions/input-family.njk:21` — Use the same `check:standards` rule as for the notification action label: every shown string setting needs a markup-is-text case or a 'Not graded' entry. A shared page-wide rule in the style of PP-4 and PP-5 ('words from the page are text, never markup') would cover all blocks.
8. `we:conformance-vectors/input-family-harness-contract.md:168` — Run a mutation or branch check over the conformance fixtures, so that removing a guard in a model must redden a case. For this rule, add a `read-only-number-stays` case: a read-only number field with `press('more')` and `ArrowUp`, expecting an unchanged value and no events.
9. `we:conformance-vectors/__tests__/input-family.vectors.test.ts:53` — Replace the exclusivity assertion in both suites with a deterministic check that every documented case/key detects its assigned fault, while allowing additional cases to detect it.
10. `we:conformance-vectors/input-family.vectors.ts:70` — Parameterize shared cases over both elements and gate coverage on every rule-to-element pair; add number/null assignment assertions for the number-field setter.
11. `we:conformance-vectors/input-family-harness-contract.md:161` — Assign identifiers to behavioral clauses and require each promised clause to reference a named executable or manual test with an observable assertion; enforce completeness with a deterministic standards check.
12. `we:conformance-vectors/notification.vectors.ts:92` — Add the missing branch cases and a deterministic clause-to-test coverage gate that distinguishes omitted, explicit-default, invalid, and combined-state inputs.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8121@280c0fff3652eedf56f91220d0b8f82039266d2f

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
