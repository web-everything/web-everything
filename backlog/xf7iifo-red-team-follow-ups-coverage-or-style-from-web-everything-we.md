---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/data-state.fixture.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8227 (head fc085320b)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8227 (reviewed head `fc085320b3fb333dbdb36853fd2e3fc01ba43214`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/data-state.fixture.ts:190` — (failing-input, degraded) The reference model accepts nonexistent calendar dates
   - Scenario: Supply as-of="2026-02-30T11:00:00Z". The extracted model parser returns March 2 without warning because Date.parse normalizes the nonexistent day. DS-2 incorporates RE-1, which explicitly rejects nonexistent days; this input should produce age-unknown and a developer warning. Add a vector covering calendar validation and reject normalized dates in the model.
   - Class: coverage-or-style (basis: Reproduced with the fixture's extracted parser and mutations disabled. The published cases omit nonexistent calendar days. This finding concerns the conformance model; no runtime implementation was tested.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/data-state.fixture.ts` — (edge-case, cosmetic) Missing counts prematurely reset contradiction warning suppression
   - Scenario: Render state="whole", used="18", of="36"; remove used; restore used="18". The extracted turn bookkeeping produces contradiction counts 1, 1, 2. Removing a count sets wasFewer to false, permitting another warning although the counts never agreed. DS-1 requires suppression until agreement; the final contradiction count should remain 1.
   - Class: coverage-or-style (basis: Reproduced using the fixture's extracted contradiction bookkeeping with mutations disabled. Existing vectors test resetting suppression through equal counts, but omit temporary missing counts. The observed defect is in the test model.)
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
