---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router.njk", "we:tests/interaction/fixtures/change-in-place.mjs", "we:tests/interaction/router-example.spec.ts", "we:tests/interaction/fixtures/__tests__/change-in-place.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add the named regression tests with assertions on cached-instance reuse, content identity, guard… (from web-everything/web-everything#8103 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router.njk:653` — Add the named regression tests with assertions on cached-instance reuse, content identity, guard arguments, and refusal destination; run them in the interaction-test gate.
2. `we:tests/interaction/fixtures/change-in-place.mjs:78` — Add a named test with a single router: change the account from a capturing `route-change` listener, let the guard refuse the reload, and expect a new document. For the whole class, a mutation run over the changed lines of the example and its fixture, which fails when a removed condition leaves the suite green.
3. `we:tests/interaction/fixtures/change-in-place.mjs:90` — Add a named test that sets `app.limit` low, overtakes the reload with a step in the same document whose loader answers after the limit, and expects the same document. The same mutation run over changed lines would catch the class.
4. `we:tests/interaction/router-example.spec.ts:1882` — Record the raw arguments and explicitly assert the account and router collection; retain that assertion as a deterministic regression gate.
5. `we:src/_includes/block-descriptions/router.njk:653` — Add named lifecycle tests for populated keep-alive storage and guard/refusal behavior after reinsertion, and run them in the interaction-test gate.
6. `we:src/_includes/block-descriptions/router.njk:782` — Add named server and service-worker contract tests asserting the required headers, authorization before conditional responses, and document-cache exclusion; include them in a deterministic test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8103@71ce2a240f69c2fe89ccbbcbaec11c807f750c07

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
