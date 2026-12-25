---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router.njk"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a contract-to-test manifest and a deterministic gate requiring referenced tests to exist and… (from web-everything/web-everything#8054 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router.njk:857` — Add a contract-to-test manifest and a deterministic gate requiring referenced tests to exist and pass, including omitted configuration alongside explicit auto.
2. `we:src/_includes/block-descriptions/router.njk:775` — Gate guard-contract changes on named navigation tests and a compile-time fixture checking the synchronous leave-guard signature.
3. `we:src/_includes/block-descriptions/router.njk:772` — Add table-driven address-contract tests and require their named cases in the contract-to-test gate.
4. `we:src/_includes/block-descriptions/router.njk:792` — Require named isolation tests through the contract-to-test gate whenever documentation specifies which regions remain available after a failure.
5. `we:src/_includes/block-descriptions/router.njk:253` — Use one helper in the example that resolves and checks a guard's address, and call it from both branches. Back it with a router conformance case in which a leave guard and an enter guard each answer `javascript:` and no script may run.
6. `we:src/_includes/block-descriptions/router.njk:789` — Add router guard conformance vectors with a coverage file, as detail-panel has with `we:detail-panel.coverage.json`, and a check:standards rule that each MUST in the guard rules names a vector.
7. `we:src/_includes/block-descriptions/router.njk:857` — Add a checked contract-to-test manifest requiring each changed scroll guarantee to reference an existing named test, or a concrete planned test for preparation work; distinguish omitted, explicit, and invalid configuration cases.
8. `we:src/_includes/block-descriptions/router.njk:772` — Extend the same contract-to-test gate to require named guard, type-check, and outlet-isolation cases for changed guarantees, with assertions recorded alongside planned cases.
9. `we:src/_includes/block-descriptions/router.njk:857` — Add a deterministic documentation-contract gate requiring every new behavioral guarantee to reference a named test; execute the referenced behavioral tests when implementation becomes available.
10. `we:src/_includes/block-descriptions/router.njk:773` — Require named behavioral or compile-time test references for added guard-contract statements through a documentation-contract validation gate.
11. `we:src/_includes/block-descriptions/router.njk` — Include error-isolation guarantees in the same deterministic contract-to-named-test gate, requiring assertions on unaffected content as well as the failed outlet.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8054@5c7d7c9f3d388ecec1509a1f8d184d7cae62d57f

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
