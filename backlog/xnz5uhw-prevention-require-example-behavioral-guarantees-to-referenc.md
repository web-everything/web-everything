---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/__tests__/block-examples.test.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Require example behavioral guarantees to reference named component tests, with a deterministic ch… (from web-everything/web-everything#8366 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/__tests__/block-examples.test.ts` — Require example behavioral guarantees to reference named component tests, with a deterministic check that those references resolve; add rendering assertions wherever existing tests do not cover the example configuration.
2. `we:src/_data/__tests__/block-examples.test.ts:73` — In the same test file, refuse node keys outside part/element/arrange/id/set/in, apply `refused` recursively to keys in nested data, and add one wrong example for each. Better still, share one validator or one table of wrong examples with the renderer's own test.
3. `we:src/_data/__tests__/block-examples.test.ts:84` — Add a wrong example per refusing branch, such as {element:'a',set:{target:'_blank'}}, {part:'button',element:'p'} and {element:'div',set:{innerHTML:'x'}}. A mutation run over the refusing lines of changed validator tests would catch the whole class.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8366@f79f150bffbd3b6a665f7c170bdb2768331bfc7f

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
