---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router.njk", "we:src/_includes/block-descriptions/prefetch-behavior.njk", "we:src/_includes/block-descriptions/resource-action.njk"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a machine-checked contract-to-test manifest requiring every lifecycle guarantee to reference… (from web-everything/web-everything#8040 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router.njk:773` — Add a machine-checked contract-to-test manifest requiring every lifecycle guarantee to reference an executable named test, with assertions covering the observable outcomes above.
2. `we:src/_includes/block-descriptions/prefetch-behavior.njk:204` — Require table-driven configuration tests for omitted, zero, and positive freshness values, plus clock-controlled expiration tests; reference their case names from the contract-to-test manifest.
3. `we:src/_includes/block-descriptions/router.njk:748` — Add deterministic outlet integration tests using independently controlled loader promises, and require their named cases in the contract-to-test manifest.
4. `we:src/_includes/block-descriptions/resource-action.njk:214` — Add event-contract tests covering shadow DOM, cancellation, success, failure, and detachment, and gate lifecycle-contract changes on named test mappings.
5. `we:src/_includes/block-descriptions/router.njk:783` — Add one sentence: a page shown when clearPrefetched() is called is not kept when it is left, or the app must reload it. Pin it with a router conformance vector: change identity on a kept page, leave, go back, and assert that the loader ran again.
6. `we:src/_includes/block-descriptions/router.njk:782` — File a router prefetch vector file under conformance-vectors/ with one case per MUST. Add a check:standards rule that reports a block page whose new MUST or MUST NOT sentence has no vector or a recorded exemption.
7. `we:src/_includes/block-descriptions/prefetch-behavior.njk:208` — Add a contract-to-test manifest and a deterministic gate requiring changed configuration guarantees to reference named tests, with omitted and explicit default values covered separately.
8. `we:src/_includes/block-descriptions/router.njk:773` — Require each normative lifecycle rule to carry a stable contract identifier mapped to a named test; gate documentation changes on complete mappings and test execution.
9. `we:src/_includes/block-descriptions/router.njk:778` — Gate a contract manifest that assigns each guarantee to either a router test or an executable consumer fixture, including success, failure, cancellation, and pending-work cases.
10. `we:src/_includes/block-descriptions/resource-action.njk:213` — Add a shared event-contract test suite for built-in and custom actions, and gate normative event documentation on named suite mappings.
11. `we:src/_includes/block-descriptions/router.njk:748` — Require documented error-handling exceptions to map to integration tests asserting both the affected component's outcome and preservation of unrelated content.
12. `we:src/_includes/block-descriptions/router.njk:775` — Require each behavioral contract clause to reference a repository-qualified named test, with a deterministic gate validating that those references resolve.
13. `we:src/_includes/block-descriptions/router.njk:780` — Gate lifecycle contract additions on resolving named tests covering each invalidation trigger and its observable cache and loader effects.
14. `we:src/_includes/block-descriptions/router.njk:748` — Require named integration-test references for outlet settlement, data inheritance, and error isolation whenever those contracts change.
15. `we:src/_includes/block-descriptions/resource-action.njk:213` — Require resolvable named event-contract tests for mandatory delivery and lifecycle statements, including shadow-root and detachment cases.
16. `we:src/_includes/block-descriptions/prefetch-behavior.njk:208` — Gate documented defaults on named tests exercising omitted configuration separately from explicit values, plus tests for documented cache interactions.
17. `we:src/_includes/block-descriptions/router.njk:782` — Use a deterministic contract-reference gate covering behavioral promises in prose and code comments, with named tests asserting startup order, loader calls, signal identity, and visible loading state.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8040@b7d6667c6260fdb1056654ff40dbd63d9dc23efc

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
