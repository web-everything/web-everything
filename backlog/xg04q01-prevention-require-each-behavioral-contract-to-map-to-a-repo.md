---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/plug-descriptions/customtextnoderegistry.njk", "we:src/_includes/project-webexpressions.njk", "we:src/_includes/block-descriptions/trusted-html.njk", "we:scripts/__tests__/expression-text-contract.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Require each behavioral contract to map to a repository-qualified named test, with a deterministi… (from web-everything/web-everything#7942 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/plug-descriptions/customtextnoderegistry.njk:15` — Require each behavioral contract to map to a repository-qualified named test, with a deterministic check that referenced cases exist.
2. `we:src/_includes/project-webexpressions.njk:75` — Gate contract additions on named behavioral-test mappings, including explicit-default and omitted-default cases, and validate those references automatically.
3. `we:src/_includes/project-webexpressions.njk:905` — Add hydration guarantees to a contract-to-test manifest and gate changes on resolving every referenced test case.
4. `we:src/_includes/project-webexpressions.njk:106` — Run documented policy examples as fixtures and require named output tests for sanitizer contracts, including default-option comparisons.
5. `we:src/_includes/project-webexpressions.njk:82` — Add a check:standards rule that each security MUST / MUST NOT on a project page carries an id mapped to a named test or conformance vector, here or in Frontier UI, and fails when the mapping is missing.
6. `we:src/_includes/block-descriptions/trusted-html.njk:31` — Add a check:standards rule over code examples in src/_includes that rejects DOMPurify.sanitize(x) without explicit options and customTextNodes.upgrade() on a clone that is not yet inserted.
7. `we:scripts/__tests__/expression-text-contract.test.mjs:32` — Assert the statement as well, for example that the escaping section matches /entities do not help/. As a general guard, a review-time mutation step should invert the sentence a contract test names.
8. `we:scripts/__tests__/expression-text-contract.test.mjs:23` — Add a guarantee-to-test manifest identifying repository-qualified files, named cases, and observable assertions, including default configurations; gate contract changes on complete mappings and successful referenced tests. Existing upstream tests can supply this evidence without duplicating the implementation here.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7942@033e328ef8365ffd303e3135fccc1cf19055ec19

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
