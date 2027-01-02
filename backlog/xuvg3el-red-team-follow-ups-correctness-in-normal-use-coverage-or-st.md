---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/arrange.fixture.ts"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8371 (head 18200cd68)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8371 (reviewed head `18200cd688b4e24e45fd37d5e36aeb09c6417877`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/arrange.fixture.ts:584` — (edge-case, degraded) The dynamic-threshold fix still rejects a conforming switcher with a one-pixel beside interval.
   - Scenario: Run switcher-threshold-xs with otherwise usual theme sizes and thresholds defined as (width &lt; 301 ? 300 : 500) + stepIndex * 20. This satisfies the documented bounds, ordering, distinguishability and equality requirements. A correct switcher is below at 299px, beside at 300px, below at 301px, and beside again at 500px. The revised forms observation passes, but atTheEdge returns ['below','beside','below'] against the vector's required ['below','beside','beside'], rejecting the correct implementation. Grading should accept this permitted width-dependent threshold.
   - Class: correctness-in-normal-use (basis: A read-only Node probe executed the shipped atTheEdge branch against the rule-compliant sweep and reproduced the mismatch. The probe also verified all documented threshold-theme constraints; it did not run the complete TypeScript fixture.)
   - Also class: coverage-or-style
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
