---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/color-key.vectors.ts", "we:conformance-vectors/__tests__/meter-limit.fixture.ts", "we:conformance-vectors/detail-panel-harness-contract.md", "we:conformance-vectors/__tests__/color-key.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Include /held in nowhere and add a faulty fixture that retains the raw relative link in a data at… (from web-everything/web-everything#8255 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/color-key.vectors.ts:425` — Include `/held` in `nowhere` and add a faulty fixture that retains the raw relative link in a data attribute; require the named case to reject it.
2. `we:conformance-vectors/__tests__/meter-limit.fixture.ts:589` — Add a deterministic parameterized observer test covering one-colour references in the first bar, last bar, and both bars.
3. `we:conformance-vectors/detail-panel-harness-contract.md:107` — Add or identify deterministic tests for both judges named 'rejects aggregate own keys above 100000', covering distributed objects, non-enumerable keys, and symbol keys, with explicit rejection assertions and an accepted boundary control.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8255@2799cd9e32ff17980ebeb036b6d1f624427ac34e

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
