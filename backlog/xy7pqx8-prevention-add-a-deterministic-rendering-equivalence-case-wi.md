---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts", "we:blocks/__tests__/unit/renderers/crossStrategy.test.ts", "we:backlog/xk4c7r9-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md", "we:blocks/renderers/jsx/render-strategy/__tests__/crossStrategy.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic rendering-equivalence case with boundary whitespace and include it in generat… (from web-everything/web-everything#8071 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts` — Add a deterministic rendering-equivalence case with boundary whitespace and include it in generated loop bodies; this repair is already requested by the whitespace row of we:backlog/xk4c7r9-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md.
2. `we:blocks/__tests__/unit/renderers/crossStrategy.test.ts` — Use template truthiness semantics in the oracle and add deterministic 0 and NaN cases requiring equivalent output or unchanged source with a diagnostic; the underlying repair is filed in we:backlog/xk4c7r9-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md.
3. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:244` — Refuse any string key that contains a backslash, or decode it before comparing. Add named cases for `{ __proto__: a }`, the quoted form and the escaped form, and add `__proto__: ` to PARTS in the random test. The scoped mutation gate in card xj8s4q2 would report the surviving mutant on this commented guard.
4. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:217` — Add a named case with a line break before `=>` to the list of texts that are left with a diagnostic. The scoped mutation gate in card xj8s4q2, whose third point covers surviving mutants on commented guards, would catch this whole class.
5. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:674` — Add the cases 'escaped quotes in {{ }} in a loop' and 'escaped quotes in bind-text in a loop' to the existing steady-time table, and let pageNames step over an unclosed quote once. A lint for super-linear regexes on this file would catch the class.
6. `we:backlog/xk4c7r9-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md:60` — Give each defect row and acceptance constraint an identifier, named planned test and observable assertion; validate that every identifier has a mapping before implementation begins.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 7 → #5473.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8071@9533adde37627b9c804908c924926c5cb78e6ab8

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
