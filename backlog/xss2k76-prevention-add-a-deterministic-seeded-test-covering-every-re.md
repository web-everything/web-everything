---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md", "we:blocks/renderers/jsx/render-strategy/crossStrategy.ts", "we:blocks/renderers/jsx/render-strategy/__tests__/crossStrategy.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic seeded test covering every required JavaScript context, asserting preservatio… (from web-everything/web-everything#8346 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md:67` — Add a deterministic seeded test covering every required JavaScript context, asserting preservation or a diagnostic, and run it in CI.
2. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:960` — Add a deterministic boundary test that observes the inspected range beyond the lookahead limit and fails when the bound is removed or enlarged.
3. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:691` — One shared attribute-expression writer for `condition` and `from` that refuses or escapes `&` as well as the double quote, with a property test that decodes each written attribute as HTML and expects the original expression back.
4. `we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md:65` — A `check:standards` rule for cards whose Done-when asks for tests named by row id: report a row still listed as open while a test with its id exists, and a removed row without such a test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8346@f9d1b3e95fdb8523d0c2159346b6e30edf7da145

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
