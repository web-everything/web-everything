---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-list.vectors.ts", "we:src/_includes/block-descriptions/record-list.njk", "we:conformance-vectors/__tests__/record-list.fixture.ts", "we:conformance-vectors/record-list-harness-contract.md", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic coverage matrix requiring named cases for day, moment, and unreadable input f… (from web-everything/web-everything#8331 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-list.vectors.ts` — Add a deterministic coverage matrix requiring named cases for day, moment, and unreadable input for each forecast date field.
2. `we:src/_includes/block-descriptions/record-list.njk:43` — Require a named geometry assertion for each line-placement guarantee in the conformance coverage manifest, enforced by a deterministic completeness check.
3. `we:conformance-vectors/record-list.vectors.ts` — Parameterize attribute lifecycle cases over row and tile, with a deterministic assertion that each supported surface has addition, replacement, and removal coverage.
4. `we:conformance-vectors/record-list.vectors.ts:794` — Add cases figure/a-hidden-value-with-an-unreadable-setting (bound 'about', as-of '') and figure/a-hidden-value-stays-silent-as-time-passes (hide, then pass 60000), each with sameAsWithout and nowhere, and a faulty sample for each. As a gate: a suite check that each feature with an 'unreadable' case or a 'pass' step also has one with a hidden value.
5. `we:conformance-vectors/record-list.vectors.ts:856` — Add figure/a-forecast-with-a-refused-link and figure/a-forecast-with-a-script-address, expecting nameParts null, with a faulty sample 'links a forecast whose link is refused'. Durable guard: a suite check that each new source of a link has a refused-address case.
6. `we:conformance-vectors/__tests__/record-list.fixture.ts:1633` — Add cases for an unreadable from, to and made, validate them in the model with isDay and momentOf, and add 'from' and 'to' to the unreadable codes of the contract. Gate: a check that each field of a structured property has an unreadable case or a line under 'Not graded'.
7. `we:conformance-vectors/record-list-harness-contract.md:146` — Add figure/markup-in-an-unreadable-setting-stays-text. Durable guard: a check that each rule which allows given text to be echoed names a markup case.
8. `we:src/_includes/block-descriptions/record-list.njk:43` — Add a wide case that checks the line count, or name the promise under 'Not graded' with its reason. Gate: a check that each sentence of a rule maps to a line in 'Rules and cases'.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8331@e4ad6e414b28511e839856ec7b841bad75de4f7e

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
