---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs", "we:src/_includes/block-descriptions/router.njk", "we:src/_data/blocks/router.json", "we:src/_includes/block-descriptions/router-example/account-change.mjs", "we:tests/interaction/router-example.spec.ts", "we:src/_includes/block-descriptions/router-example/__tests__/ask-before-leaving.test.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/account-change.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Parameterize the stale-approval interaction test over reload and replace and run both cases in th… (from web-everything/web-everything#8108 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:21` — Parameterize the stale-approval interaction test over reload and replace and run both cases in the interaction CI gate.
2. `we:src/_includes/block-descriptions/router.njk:742` — Gate the interaction suite on a test that separately asserts preservation after action settlement and eviction after explicit clearing.
3. `we:src/_includes/block-descriptions/router.njk:801` — Add a deterministic interaction test with a deferred transition callback, asserting no early effects and the expected effects after insertion, and include it in CI.
4. `we:src/_data/blocks/router.json:30` — Add an interaction CI case using an explicit non-root base and an initial address outside it, with assertions on the resulting URL and history length.
5. `we:src/_includes/block-descriptions/router-example/account-change.mjs:65` — Add two cases to we:tests/interaction/router-example.spec.ts that answer the reload, or /login, with 204 and assert that the root element has display 'none'. For the class: a mutation check over the router-example modules that fails when a deleted statement leaves the suite green.
6. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:21` — Run the existing 'a late yes to a reload does nothing once another entry is current' test over both types (reload and replace). For the class: a mutation check over the router-example modules that also removes single alternatives from a regular expression.
7. `we:src/_includes/block-descriptions/router-example/account-change.mjs:55` — Add an assertion to the prepared-page test that page.session is a new object after prerenderingchange, and that an askAndWrite() started before it gives false. For the class: the same mutation check over the router-example modules.
8. `we:src/_includes/block-descriptions/router.njk:743` — A check:standards rule that requires each MUST in we:src/_includes/block-descriptions/router.njk to name either a test or an explicit 'not exercised by the example' marker.
9. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:21` — Parameterize the stale-approval regression over reload and replace and run both cases in CI.
10. `we:src/_includes/block-descriptions/router-example/account-change.mjs:66` — Add CI cases that hold replacement responses and assert invisibility for both activationStart and navigational-prefetch paths.
11. `we:src/_includes/block-descriptions/router.njk:743` — Map each guarantee to an existing named CI test, adding observable assertions where coverage is absent.
12. `we:tests/interaction/router-example.spec.ts` — Parameterize the late-approval regression test over reload and replace, with explicit assertions on current entry identity, URL, and state.
13. `we:src/_includes/block-descriptions/router.njk` — Add deterministic interaction tests that assert kept input survives settlement and that delayed transition updates prevent all three observable effects until content is attached.
14. `we:src/_data/blocks/router.json:30` — Add an interaction test using a non-root base and an initial URL outside it, asserting replacement URL and history length.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8108@38c9ce020b1e9311121a98c196ce75cbf5d9a5aa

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
