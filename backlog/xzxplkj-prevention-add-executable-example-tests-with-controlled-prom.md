---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/autocomplete.njk", "we:src/_data/blocks/autocomplete.json", "we:conformance-vectors/autocomplete-harness-contract.md", "we:conformance-vectors/__tests__/autocomplete.vectors.test.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add executable example tests with controlled promises, and a deterministic coverage gate requirin… (from web-everything/web-everything#8230 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/autocomplete.njk:32` — Add executable example tests with controlled promises, and a deterministic coverage gate requiring named tests for page-owned behavioral guarantees as well as field rules.
2. `we:src/_data/blocks/autocomplete.json:43` — Add a request observation and faulty sample, and extend the coverage gate to require negative side-effect guarantees to map to named assertions.
3. `we:src/_includes/block-descriptions/autocomplete.njk:22` — Track deferred guarantees in a machine-checked coverage inventory requiring named tests, including separate omitted-setting and explicit-setting cases for defaults.
4. `we:src/_includes/block-descriptions/autocomplete.njk:47` — Run the page's inline example in a test, as we:tests/interaction/router-example.spec.ts does for the router: assert that a cross-origin id and a javascript: id do not navigate. More generally, a check:standards rule that flags location.assign, location.replace or location.href in a block-description example that no test loads.
5. `we:conformance-vectors/autocomplete-harness-contract.md:1067` — Add the page's duties to the "Not graded" cells of AC-5 and AC-8, and cover the example with a test that answers out of order and one that rejects. A gate could require each "the page MUST" in a rule to have a case or a "Not graded" entry.
6. `we:conformance-vectors/__tests__/autocomplete.vectors.test.ts:48` — Keep explicit named witnesses and their asserted keys, generate the exhaustive impact table, and add a CI gate checking generated-table drift.
7. `we:src/_includes/block-descriptions/autocomplete.njk:41` — Execute the published example in CI with controlled promises covering out-of-order completion and rejection, and assert the resulting suggestions, status, and waiting behavior.
8. `we:src/_includes/block-descriptions/autocomplete.njk:14` — Add deterministic tests that execute the documented handler with controlled promises, and require named executable coverage for page-owned guarantees alongside component vectors.
9. `we:src/_data/blocks/autocomplete.json` — Add a request-count observation and a deterministic driver test that fails when an implementation initiates a request.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8230@7d577f9916cae9f512a05c11570ce1a0d58e3e33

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
