---
kind: story
size: 2
status: open
scope: ["we:src/_data/blocks/record-list.json"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8116 (head d4f108bc0)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8116 (reviewed head `d4f108bc030e9f847b8db8b179dc8e274d838a1f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_data/blocks/record-list.json:54` — (failing-input, degraded) Row notes type excludes supported numbers and booleans
   - Scenario: Generate a React wrapper for we-record-row and pass notes={[true, false, 0]}. The new manifest type produces notes?: readonly (string | null)[], making this valid input a TypeScript error. RL-10 explicitly supports numbers and booleans, and the existing yes-no-and-zero-note-lines conformance case requires Yes, No and 0. The property type should include these supported values.
   - Class: correctness-in-normal-use (basis: A read-only Node probe loaded the actual conformance vector and committed manifest, confirming that all three required inputs are excluded by the new type. The React emitter copies that type into its props interface. Compiler execution was unavailable because checkout dependencies are missing.)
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
