---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md", "we:blocks/renderers/jsx/render-strategy/crossStrategy.ts", "we:blocks/renderers/jsx/render-strategy/__tests__/crossStrategy.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic, seeded property test generating interpolation across all four JavaScript con… (from web-everything/web-everything#8346 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md:67` — Add a deterministic, seeded property test generating interpolation across all four JavaScript contexts and checking preservation or a diagnostic.
2. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:375` — Rewrite handlers only through the attributes of real opening tags (`piecesOf` plus the attribute reader), and add a generated test that puts every construct `lower` converts inside a quoted attribute and inside a JavaScript string and expects unchanged source. File it as a row on card 8780.
3. `we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md:67` — Extend the random sources in `we:crossStrategy.test.ts` with `{{x}}` in each JavaScript context, including an object that begins right after the outer brace, and require unchanged source or a diagnostic that names that fragment. Done-when item 2 of open card 8780 asks for most of this, but no gate enforces it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8346@19291130df98882df881c142b9eefd04ca09e559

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
