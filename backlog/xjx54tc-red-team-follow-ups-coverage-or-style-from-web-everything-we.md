---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/picture-pair.vectors.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8298 (head 442607d48)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8298 (reviewed head `442607d48f3542a9c6270ee791e94b6e5269df0b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/picture-pair.vectors.ts:129` — (edge-case, degraded) The negative-size picture is never opened or enlarged.
   - Scenario: The new case renders picture 0 without dimensions and picture 1 with size [-390, 320], but presses and enlarges only picture 0. A model mutation that refuses enlargement for negative dimensions passes all 45 cases. Changing this case to press picture 1 exposes an enlarged mismatch. That picture should also enlarge using its file's own proportions.
   - Class: coverage-or-style (basis: An in-memory mutation probe passed every existing vector expectation; pressing the negative-size picture exposed the missing check. This establishes a coverage gap, not an observed runtime defect.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/picture-pair.vectors.ts:189` — (edge-case, degraded) The recovered-file case accepts a control that no longer opens its picture.
   - Scenario: In fail/loads-after-all, picture 0 fails and then arrives successfully. The case checks drawing, control count and signs without pressing the recovered control. A model mutation that restores those observations but ignores presses on recovered pictures passes all 45 cases. Appending press(0) exposes open and shown mismatches. The recovered control should open picture 0.
   - Class: coverage-or-style (basis: An in-memory mutation probe passed every existing vector expectation; adding a press after recovery exposed the missing check. No browser implementation failure is claimed.)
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
