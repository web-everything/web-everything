---
bornAs: x211r6g
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/"]
dateOpened: "2026-12-25"
tags: []
---

# The frame rules of the picture pair harness have no tests of their own

`we:conformance-vectors/picture-pair-harness-contract.md` says how a driver looks at frames after the mark:

- It observes no sooner than half a second after the mark, and no sooner than the second frame.
- A hit that two reads in a row have is found.
- A single hit is not settled. Only a picture of every frame painted since the mark can clear it.
- No picture clears a hit that was hidden or only read out.

These rules are only text today. `we:conformance-vectors/__tests__/picture-pair.vectors.test.ts` checks what happens with a
finished `not settled`, not how a driver gets there. A driver that applies the rules wrongly could pass a faulty part.

The finding comes from the review of PR #8061.

## Acceptance

- [A1] **Executable** — One function in `we:conformance-vectors/` takes the reads, their times and the pictures, and returns found, not found or not settled for each hit. The contract names it as the reference for the rules above.
- [A2] **Executable** — Named tests with made-up times pin each rule: too short a wait, two hits in a row, a single hit with one frame missing, a single hit with every frame pictured, and a hidden hit that no picture clears.
- [A3] **Executable** — For each rule, a faulty variant of the function turns its test red.

## Planned regression coverage

These are planned cases, not claims of protection that exists.

| Acceptance | Planned test file | Named planned case | Observable assertion |
| --- | --- | --- | --- |
| A1, A2 | `we:conformance-vectors/__tests__/picture-pair.frames.test.ts` (new) | `an isolated hit remains unsettled with a missing painted frame` | The answer is not settled, and names the hit |
| A2 | `we:conformance-vectors/__tests__/picture-pair.frames.test.ts` (new) | `screenshots cannot clear a hidden or read-out hit` | With every frame pictured, the hit stays not settled |
| A2 | `we:conformance-vectors/__tests__/picture-pair.frames.test.ts` (new) | `two reads in a row are found` | The answer is found, whatever the pictures show |
| A2 | `we:conformance-vectors/__tests__/picture-pair.frames.test.ts` (new) | `an observation before half a second or two frames is refused` | The function refuses to answer |
| A3 | `we:conformance-vectors/__tests__/picture-pair.frames.test.ts` (new) | `each faulty variant is caught` | One named variant per rule turns the matching case red |

## Non-goals

- [N1] No driver for a browser or another platform. The write probe is card 8770.

## Edge cases this change must handle

1. **Untrusted text** — n/a: the function gets numbers and lists from a test driver.
2. **Truncated reads** — a missing frame or picture gives not settled, never not found.
3. **Shared state files** — n/a: no file is written.
4. **Fail closed** — reads without a time, or out of order, are refused.
5. **Identity scoping** — n/a: no person or account is involved.
6. **State over time** — each mark starts anew; nothing from the time before it counts.
7. **Who wrote it** — n/a: no authorship is read.

## Duplicate admission

Card 8770 is about the write probe; no card is about the frame rules.
