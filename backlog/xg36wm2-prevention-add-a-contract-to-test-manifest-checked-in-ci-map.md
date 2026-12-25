---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router.njk", "we:src/_includes/block-descriptions/resource-action.njk"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a contract-to-test manifest checked in CI, mapping each guarantee to an existing named test;… (from web-everything/web-everything#8064 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router.njk:894` — Add a contract-to-test manifest checked in CI, mapping each guarantee to an existing named test; those tests should assert abort signals, guard and loader calls, rendered content, retained instances, and speculation-rule timing.
2. `we:src/_includes/block-descriptions/resource-action.njk:235` — Gate event-contract changes on named lifecycle tests that inspect actual event targets, composed flags, exact detail keys, notification counts, Set membership during callbacks, and router loader behavior with overlapping actions.
3. `we:src/_includes/block-descriptions/router.njk:789` — Exercise the published dialog example in a named test and gate changes to that example on the test, including both permitted and rejected consent.
4. `we:src/_includes/block-descriptions/router.njk:899` — Add a tested integration example and a CI contract mapping covering operation order, the anonymous default, account-object identity, language changes, and restored-page visibility.
5. `we:src/_includes/block-descriptions/router.njk:910` — Add a test that extracts the recipes from we:src/_includes/block-descriptions/router.njk and runs them against a light-DOM view and a shadow-root view, asserting that every view is cleared and that a stale yes does not navigate. Until then, state in the recipe that views in shadow roots must be reached separately.
6. `we:src/_includes/block-descriptions/router.njk:900` — Add a clear/evict operation to the ResourceCacheProvider contract, with a conformance vector asserting that a persistent provider holds no entries of the old account after sign-out, and name that call in step 1.
7. `we:src/_includes/block-descriptions/resource-action.njk:228` — Add conformance vectors for the router and Resource Action covering these MUSTs, plus a check:standards rule that a block's event fields in JSON (composed, target, detail) agree with its description page.
8. `we:src/_includes/block-descriptions/router.njk:884` — Add a contract-to-test registry and a deterministic check requiring each new normative guarantee to reference a named test; verify assertion strength separately.
9. `we:src/_includes/block-descriptions/router.njk` — Include executable documentation examples in the contract-to-test registry, with a deterministic gate requiring named scenario tests for their stated guarantees.
10. `we:src/_includes/block-descriptions/resource-action.njk:227` — Gate new event-contract guarantees on registered named tests covering payload, propagation, ordering, and lifecycle outcomes, including explicit checks that distinguish configured values from defaults.
11. `we:src/_includes/block-descriptions/router.njk:898` — Add a deterministic contract-to-test manifest check requiring each behavioral guarantee to reference an existing named test; implement the corresponding behavioral assertions.
12. `we:src/_includes/block-descriptions/resource-action.njk:226` — Require event-contract entries to map to named lifecycle and consumer tests through a deterministic manifest gate, including default event options and concurrent actions.
13. `we:src/_includes/block-descriptions/router.njk:779` — Exercise published recipes in named browser fixtures and gate behavioral-contract references against those tests.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8064@74b57b258397f2fef1ad269074c1d4a3994332d8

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
