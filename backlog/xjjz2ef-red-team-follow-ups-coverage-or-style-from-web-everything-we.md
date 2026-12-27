---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/button.vectors.ts"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8122 (head dc9972780)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8122 (reviewed head `dc997278005e2831bf5596be6875011768b7b99c`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/button.vectors.ts:68` — (edge-case, degraded) All 29 conformance cases accept switches and disclosures that never turn off.
   - Scenario: In an in-memory copy of we:button.fixture.ts, replace both toggling assignments with pressed=true and open=true. All 29 vectors still pass. Clicking either control twice then produces states true,true and events reporting true twice; BT-5 and BT-6 require true,false. No vector exercises the reverse transition.
   - Class: coverage-or-style (basis: A dependency-free Node probe executed the mutated fixture against every shipped vector and observed zero failures, then reproduced the incorrect second-click results. This demonstrates a conformance coverage gap, not an observed production runtime defect.)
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
