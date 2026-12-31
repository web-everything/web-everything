---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/blocks/slider.json", "we:conformance-vectors/input-family-harness-contract.md", "we:custom-elements.json", "we:conformance-vectors/__tests__/input-family.fixture.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic coverage gate requiring documented property defaults and setter guarantees to… (from web-everything/web-everything#8250 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/blocks/slider.json:21` — Add a deterministic coverage gate requiring documented property defaults and setter guarantees to reference named conformance cases with value and event assertions.
2. `we:conformance-vectors/input-family-harness-contract.md:188` — Add a deterministic contract-coverage check requiring each forwarding exception to reference a named vector asserting the forwarded value.
3. `we:src/_data/blocks/slider.json:21` — A check:standards rule that every writable property in a block's data with a conformance suite is named by a harness step or listed in the contract's not-covered column.
4. `we:custom-elements.json:10868` — A deterministic check that regenerates the manifest in memory and fails when it differs from the committed we:custom-elements.json.
5. `we:conformance-vectors/__tests__/input-family.fixture.ts:427` — Make the line test compare the full set of broken keys for a sample and case with the keys on its line, or let a line declare itself exact.
6. `we:src/_data/blocks/slider.json:21` — Add a parameterized conformance test covering all three omitted defaults and nondefault property assignments, including event assertions, and require it in the standards suite.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8250@3787fe71551438ce04eee736879bdebe027222ac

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
