---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/"]
dateOpened: "2026-12-25"
tags: []
---

# The frame rules of the picture pair harness have no tests of their own

we:conformance-vectors/picture-pair-harness-contract.md says how a driver looks at frames: observe no sooner than half a second and two frames after the mark; two reads in a row count as found; a single hit stays not settled until a picture of every painted frame clears it; no picture clears a hidden or read-out hit. Only we:conformance-vectors/__tests__/picture-pair.vectors.test.ts touches this, and only with a finished answer. Put the decision into one small function in we:conformance-vectors that takes the reads, the times and the pictures, and test it with made-up times: the shortest wait, two hits in a row, one hit with a missing frame, one hit with every frame pictured, and a hidden hit that no picture clears. The contract then points at that function.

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

## Duplicate admission

Card 8770 is about the write probe; no card is about the frame rules
