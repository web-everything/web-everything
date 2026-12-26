---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts", "we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs", "we:blocks/renderers/jsx/render-strategy/__tests__/crossStrategy.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Write every attribute value in lower through one helper that refuses a double quote with a diagno… (from web-everything/web-everything#8109 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:495` — Write every attribute value in lower through one helper that refuses a double quote with a diagnostic, and add a table test that runs each lowered form (if, for-each, resource) with a quote in its expression. File it as a row of card 8780 under lower.
2. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:617` — Add the two sources above as cases beside 'reads a pattern %s to its end', and compare afterPattern with the former PATTERN on random short texts of / [ ] backslash and line breaks.
3. `we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md` — Add a deterministic check that each required card row identifier maps to a test declaration, or an explicitly named planned test while the card remains preparatory.
4. `we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs:672` — Assert the generator-support explanation for a valid unsupported type such as import('x'), so removing that explanation deterministically fails the named test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8109@9cc0205d6615adf4494ff27f8b7dd15ab564a1b6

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
