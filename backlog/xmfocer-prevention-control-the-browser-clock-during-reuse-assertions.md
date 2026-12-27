---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tests/interaction/router-example.spec.ts", "we:src/_includes/block-descriptions/router.njk", "we:tests/interaction/fixtures/router-adapter.mjs", "we:tests/interaction/fixtures/__tests__/router-adapter.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Control the browser clock during reuse assertions and add a named adapter-matrix test covering a… (from web-everything/web-everything#8113 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tests/interaction/router-example.spec.ts:1282` — Control the browser clock during reuse assertions and add a named adapter-matrix test covering a short positive window, such as 'reuse checks accept a 0.5 ms freshness window'.
2. `we:src/_includes/block-descriptions/router.njk:746` — Add the named speculation-rule assertion to the conformance suite and verify that including the current address makes it fail.
3. `we:src/_includes/block-descriptions/router.njk:1240` — Add the named refusal-recovery test with a pending successor guard and assert exactly one route-change for the restored page.
4. `we:src/_includes/block-descriptions/router.njk:1240` — Add a named test beside 'one that navigates as it comes', for example 'one that navigates to a page whose guard refuses: route-change has come for the page it is back on'. For the class: a check:standards rule that each MUST added to we:src/_includes/block-descriptions/router.njk names a test title or an adapter feature flag.
5. `we:src/_includes/block-descriptions/router.njk:746` — Add a `speculationRules` flag to the adapter's features, with a test that is skipped when false and otherwise asserts that no script[type=speculationrules] matches location.href. The check:standards rule that ties each new MUST to a test title or feature flag would cover the class.
6. `we:tests/interaction/fixtures/router-adapter.mjs:40` — When ROUTER_ADAPTER is not set, assert that adapter.unchecked equals {} in 'the numbers and the reasons of the adapter are ones that the page allows'.
7. `we:tests/interaction/router-example.spec.ts:1277` — Control the browser clock for freshness assertions and add an adapter conformance matrix covering zero, a short positive duration, and the sample duration.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8113@26bad3a31b30c8813d8107140b5b69780c52e2e6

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
