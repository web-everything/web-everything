---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic parameterized rejection test covering false, 0, and other supplied non-string… (from web-everything/web-everything#8277 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/gen-wrapper/genWrapper.mjs:305` — Add a deterministic parameterized rejection test covering false, 0, and other supplied non-string fieldName values while preserving support for an omitted fieldName.
2. `we:scripts/gen-wrapper/genWrapper.mjs:367` — Add a parameterized generation-and-execution test for declaration names matching each target's runtime dependencies, requiring rejection or successful execution.
3. `we:scripts/gen-wrapper/genWrapper.mjs:388` — Add a deterministic rejection table for missing hyphens, reserved names, uppercase starts, forbidden characters, and non-string tags.
4. `we:scripts/gen-wrapper/genWrapper.mjs:378` — Add an it.each to we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs with `script`, `iframe`, `font-face` and `annotation-xml`, expecting 'not a name that a custom element can have' for every target. For the class: a mutation gate over the refusal conditions of the generator that fails when a removed condition reddens no test.
5. `we:scripts/gen-wrapper/genWrapper.mjs:305` — Extend the it.each 'refuses the name %j of a property or an event, which is no text' with a one-item array and a number for tagName and fieldName. The same mutation gate over the generator's refusal conditions would catch the whole class.
6. `we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs:1675` — Add a deterministic parameterized rejection test covering malformed and reserved tag names, with explicit toThrow assertions.
7. `we:scripts/gen-wrapper/genWrapper.mjs:367` — Add a deterministic parameterized test covering component names that shadow each target's generated global references, including Vue Map and Object.
8. `we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs:1678` — Add a deterministic rejection table for malformed and reserved custom-element tags, alongside explicit acceptance cases for valid tags.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8277@fa4c2b367242325ac81cc620b2b3d3578422e046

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
