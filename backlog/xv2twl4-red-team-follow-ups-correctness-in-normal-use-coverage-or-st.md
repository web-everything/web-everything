---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/record-chart.vectors.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8321 (head 5fc868897)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8321 (reviewed head `5fc868897027b8c0a2a8f6c2aac9ab64313e6c11`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/record-chart.vectors.ts:407` — (failing-input, degraded) Hidden-count checks reject valid SVG dimensions that coincide with the counts.
   - Scenario: Run a-hidden-value-keeps-its-partial-count-back-columns with its supplied values and coverage, using an SVG with height="59" and viewBox="0 0 300 59". Withhold the hidden value and all its coverage. The contract searches drawing attributes for nowhere texts, so the unrelated height makes '59' present: nowhere returns ['37','22'] instead of ['37','59','22'], rejecting the conformant chart. Unrelated geometry should not count as disclosure of the hidden coverage.
   - Class: correctness-in-normal-use (basis: The harness permits implementation-chosen plot heights and defines nowhere to include drawing attributes. A read-only Node probe confirmed this collision using the exact new sentinel texts and SVG attributes; no browser implementation was executed.)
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
