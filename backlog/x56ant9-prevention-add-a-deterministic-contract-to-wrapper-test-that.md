---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/blocks/master-detail.json", "we:scripts/__tests__/gen-cem.test.mjs", "we:backlog/8773-the-wrapper-generator-keeps-every-attribute-name-as-the-mani.md", "we:custom-elements.json"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic contract-to-wrapper test that asserts both real fields remain readonly and ne… (from web-everything/web-everything#8116 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:src/_data/blocks/master-detail.json:29` — Add a deterministic contract-to-wrapper test that asserts both real fields remain readonly and neither receives a generated assignment.
2. `we:scripts/__tests__/gen-cem.test.mjs:65` — Parse every authored property type in a TypeScript type alias and fail the test on syntax diagnostics, with an invalid-type negative fixture.
3. `we:backlog/8773-the-wrapper-generator-keeps-every-attribute-name-as-the-mani.md:22` — Require each completed acceptance item to reference an existing named test, validated by a deterministic acceptance-to-test reference check.
4. `we:src/_data/blocks/master-detail.json:31` — Add to the all-blocks test in we:scripts/__tests__/gen-cem.test.mjs: a property whose description says "Method name(" must have `kind: 'method'`, and the reverse, in the same way that "agrees with the text of every block about what can only be read" does for `readonly`.
5. `we:custom-elements.json:3328` — Add a deterministic test that compares we:custom-elements.json with `cemModules(block, {})` for every block, ignoring cssProperties. It needs no frontierui checkout.
6. `we:src/_data/blocks/master-detail.json:29` — Add a named contract regression test asserting the generated openId and form members are read-only.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 6 → #5473, finding 8 → #5473.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8116@d4f108bc030e9f847b8db8b179dc8e274d838a1f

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
