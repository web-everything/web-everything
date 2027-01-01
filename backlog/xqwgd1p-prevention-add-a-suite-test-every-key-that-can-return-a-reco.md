---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-chart.vectors.ts", "we:conformance-vectors/__tests__/record-chart.fixture.ts", "we:conformance-vectors/__tests__/record-chart.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a suite test: every key that can return a record name (saidMissing, namedBeside, saidNotDrawn… (from web-everything/web-everything#8335 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-chart.vectors.ts:437` — Add a suite test: every key that can return a record name (`saidMissing`, `namedBeside`, `saidNotDrawn`, `latestName`) must have, for each form it is asked on, one case with a hidden name and a `nowhere` entry. Then add the parts case and let the model's `nowhere` also search `saidMissing`. Not captured by a gate today; to be filed.
2. `we:conformance-vectors/__tests__/record-chart.fixture.ts:712` — State in the contract row of `saidMissing` what a hidden value returns, and add the `parts` form to `a-hidden-value-keeps-its-partial-count-back` with `saidMissing` asked. A mutation run over the fixture's conditions would catch the class, since an untested condition survives. Not captured by a gate today; to be filed.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8335@ffd6cd38c905ac2e86e7a3bf775e887c4f413285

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
