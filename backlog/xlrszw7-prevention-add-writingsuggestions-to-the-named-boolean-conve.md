---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs", "we:scripts/gen-wrapper/genWrapper.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add writingsuggestions to the named boolean-conversion test and run it in the required generator… (from web-everything/web-everything#8073 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs` — Add writingsuggestions to the named boolean-conversion test and run it in the required generator test gate.
2. `we:scripts/gen-wrapper/genWrapper.mjs` — Add generated-wrapper integration tests for connection-time attributes and server-rendered attributes to the required generator test gate.
3. `we:scripts/gen-wrapper/genWrapper.mjs:105` — Add a test that collects the on* names from TypeScript's installed we:lib.dom.d.ts and expects generateWrapper to refuse each one for both targets, plus one `onms...` case.
4. `we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs:233` — Add `writingsuggestions` to the name list of that test, or export the list of word attributes and iterate over it in the test.
5. `we:scripts/gen-wrapper/genWrapper.mjs:156` — Validate tag, attribute, event and property names once in generateWrapper against a strict pattern and throw otherwise, or emit them with JSON.stringify, with a test that passes a name containing a quote for each target.
6. `we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs` — Add writingsuggestions to the named test, asserting both boolean values for both targets and Vue's undefined default, and require the suite in CI.
7. `we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs` — Require integration tests that inspect attributes inside connectedCallback and assert their names and values in server-rendered output.
8. `we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs` — Add writingsuggestions to the named parameterized test, asserting both boolean values and Vue's undefined default, and require that suite in CI.
9. `we:scripts/gen-wrapper/genWrapper.mjs` — Add required integration tests observing attributes inside connectedCallback and asserting attributes in generated server output.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8073@5a87995ab25f6ac5404a6dbd32997b1b752e05d2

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
