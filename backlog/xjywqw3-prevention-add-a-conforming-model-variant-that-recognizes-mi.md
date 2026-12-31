---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/file-field.vectors.ts", "we:src/_includes/block-descriptions/color-key.njk", "we:conformance-vectors/color-key.vectors.ts", "we:conformance-vectors/color-key-harness-contract.md", "we:conformance-vectors/__tests__/data-state.fixture.ts", "we:conformance-vectors/__tests__/page-address.test.ts", "we:conformance-vectors/__tests__/file-field.vectors.test.mjs", "we:conformance-vectors/__tests__/color-key.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a conforming model variant that recognizes MIME aliases and deterministically require every v… (from web-everything/web-everything#8272 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/file-field.vectors.ts:273` — Add a conforming model variant that recognizes MIME aliases and deterministically require every vector to accept it; distinguish unknown types from recognized equivalent types.
2. `we:src/_includes/block-descriptions/color-key.njk:16` — Add a synchronous observation immediately after hiding the label and a delayed-removal faulty sample; gate same-turn guarantees on assertions made before yielding.
3. `we:conformance-vectors/color-key.vectors.ts:797` — Add a case such as `markup-in-a-name-by-reference-is-text` (referenced words `<u>Stock</u>`, expecting `name` unchanged and `noElement: ['u']`) with a faulty sample. For the whole class, add a check over the suites: each input that supplies text a part may write must appear in at least one case with a `<` in it.
4. `we:conformance-vectors/color-key-harness-contract.md:29` — Require an observation before waiting in same-turn removal cases, and add a faulty sample that removes the sign only in its single deferred redraw; require the named case to reject it.
5. `we:conformance-vectors/__tests__/data-state.fixture.ts:333` — Add a named year-zero-leap-day regression case to we:web-everything/conformance-vectors/__tests__/data-state.vectors.test.ts, asserting that the timestamp remains a known moment without a warning.
6. `we:conformance-vectors/color-key.vectors.ts` — Extend a-label-hidden-later-takes-the-own-sign in we:web-everything/conformance-vectors/__tests__/color-key.vectors.test.ts with same-turn assertions that the sign and data-own-sign are absent, and a delayed-removal sample that still performs exactly one redraw.
7. `we:conformance-vectors/__tests__/page-address.test.ts:11` — Choose the contracts to check from the data, not the wording: any suite whose vectors expect address-bearing keys (pressValue, origins, absolute hrefs) must name its page address in its contract, and the test fails when such a contract has none. This could live in check:standards or in we:conformance-vectors/__tests__/page-address.test.ts.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8272@e8bb2f6ed5b4d2afee090d366d82e9715434add4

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
