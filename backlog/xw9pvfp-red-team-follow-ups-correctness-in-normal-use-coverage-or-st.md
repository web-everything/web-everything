---
kind: story
size: 2
status: open
scope: ["we:src/plateau/simulator/model.test.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from plateauapp/plateau-app#323 (head 75913088c)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#323 (reviewed head `75913088cdd4264d0e1c46a10c9ee8aa226a510b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/simulator/model.test.ts:89` — (failing-input, degraded) The new simulator callback introduces a strict TypeScript error.
   - Scenario: With dependencies installed, run tsc --noEmit using the existing we:tsconfig.json. The JavaScript helper declares fn without a type, so workUnits provides no contextual type for the new callback's round parameter. With strict enabled, this introduces TS7006: parameter 'round' implicitly has an 'any' type. Type the helper callback or annotate round so this change introduces no new type-checking error.
   - Class: correctness-in-normal-use (basis: Static evidence: we:tsconfig.json enables strict and allowJs, and workUnits has no callback annotation or declaration file. This was not live-reproduced because TypeScript is not installed in the checkout.)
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
