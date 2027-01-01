---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/record-list.njk", "we:src/_includes/block-descriptions/autocomplete.njk", "we:conformance-vectors/__tests__/record-plan.fixture.ts", "we:conformance-vectors/record-plan-harness-contract.md", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add named example regression tests that execute the displayed script and assert selection and con… (from web-everything/web-everything#8327 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/record-list.njk:59` — Add named example regression tests that execute the displayed script and assert selection and content after each fragment transition.
2. `we:src/_includes/block-descriptions/autocomplete.njk:39` — Add a named regression test executing the example with an unreadable result URL and asserting the resulting suggestions and error state.
3. `we:conformance-vectors/__tests__/record-plan.fixture.ts:451` — Use table-driven vectors with a named case for each link-state prerequisite, including a refused object without a reason.
4. `we:conformance-vectors/record-plan-harness-contract.md:1066` — A shared test over all record suites: each suite whose rule table names RV-6 must have a resolved link object with a `javascript:` address and one with a user name or password, or say in its 'Not graded' cell that it has none. In the Plan, add those two steps and a `nowhere` for what the refused addresses hold, with a faulty sample that trusts a resolved object.
5. `we:src/_includes/block-descriptions/autocomplete.njk:39` — Run the example scripts from the description pages in a browser spec, as we:tests/interaction/router-example.spec.ts does, and add a check that lists every module script in block-descriptions that no spec names.
6. `we:conformance-vectors/record-list.vectors.ts:10` — Let the pattern for inline credentials also match an empty user name, with a should-refuse test in we:scripts/__tests__/secret-scrub.test.mjs and a named exception for made-up values on reserved example hosts. Nobody then needs to split a string.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8327@040e6e43c8db7764bf4e0b24b4a8718c2efb5688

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
