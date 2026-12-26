---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/gen-cem.test.mjs", "we:custom-elements.json", "we:scripts/gen-cem.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic wrapper-generation regression test asserting that options attribute input rem… (from web-everything/web-everything#8114 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/gen-cem.test.mjs:46` — Add a deterministic wrapper-generation regression test asserting that options attribute input remains supported and no assignment to the readonly options property is generated.
2. `we:custom-elements.json:2689` — Add a deterministic check, gen:cem --check, that compares the committed we:custom-elements.json with fresh output and runs in check:standards or CI, as gen-wrapper's --check already does for wrappers.
3. `we:scripts/gen-cem.mjs:101` — Add a check:standards rule that readonly and reflects in src/_data/blocks/*.json must be real booleans, or have the generator refuse any other type.
4. `we:scripts/__tests__/gen-cem.test.mjs:46` — Add a deterministic wrapper-generation regression test covering readonly and writable properties together.
5. `we:scripts/__tests__/gen-cem.test.mjs:46` — Add a deterministic wrapper-generation regression test using generated CEM with both readonly and writable properties, asserting that only writable properties receive assignments.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8114@40814866a831c0414b8260d0fed8f9734fdaf9c6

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
