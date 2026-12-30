---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/webdirectives-ssr.vectors.ts", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic coverage check requiring a named login-refusal vector for every documented ad… (from web-everything/web-everything#8209 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/webdirectives-ssr.vectors.ts` — Add a deterministic coverage check requiring a named login-refusal vector for every documented address attribute, including poster.
2. `we:conformance-vectors/webdirectives-ssr.vectors.ts:454` — Add a vector-suite test that holds the list of checked attributes from the rule and requires, for each refusal reason (scheme, login), at least one case per attribute.
3. `we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts:478` — Select the cases by id pattern instead of by a fixed list: every `address-*-refused` and `address-login-*` case must hold no address attribute, and every `address-*-kept` case must write its data values as they are.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8209@076a977ed567c7bba86e23f559803638dfa54a7b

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
