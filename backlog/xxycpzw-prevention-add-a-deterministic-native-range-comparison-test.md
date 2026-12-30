---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/input-family.fixture.ts", "we:conformance-vectors/__tests__/tabs.fixture.ts", "we:playwright.config.ts", "we:./__tests__/playwright.config.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic native-range comparison test covering explicit min, omitted min with a value… (from web-everything/web-everything#8217 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/input-family.fixture.ts:375` — Add a deterministic native-range comparison test covering explicit min, omitted min with a value attribute, and omitted min without a value attribute before accepting numeric conformance expectations.
2. `we:conformance-vectors/__tests__/tabs.fixture.ts:136` — Generate cancellation cases from an activation-mode × input-method matrix, with explicit selection, panel visibility, and focus assertions for every combination.
3. `we:playwright.config.ts:40` — In we:config/__tests__/playwright-config.test.ts, read we:tests/interaction/router-example.spec.ts as text and assert that every entry of ROUTER_IN_WEBKIT (exported) is the beginning of at least one test title; or select the cases by a Playwright tag on the tests themselves, so there is no second list.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8217@dce3f32f2d321f2db4ac8513541518102c05d302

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
