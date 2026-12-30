---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/input-family.fixture.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8217 (head eb0e6c0ab)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8217 (reviewed head `eb0e6c0abf69ff2454e09b595380df7d905862d8`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/input-family.fixture.ts:376` — (edge-case, degraded) Decimal step rounding drops a valid slider upper endpoint.
   - Scenario: Render a slider with min="0", max="0.3", step="0.1" and value="0.3". The new normalization formula computes 0.30000000000000004, treats it as above max, and subtracts a whole step before rounding, producing 0.2. The reference model should retain the valid endpoint 0.3. The integer-only slider vectors miss this case.
   - Class: coverage-or-style (basis: A direct Node probe of the normalization arithmetic reproduced 0.2 for this input. This affects the test-only reference model and its fractional-step coverage; the slider runtime is not implemented yet.)
   - Claude's re-check: demonstrated break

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
