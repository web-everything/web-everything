---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/__tests__/record-chart.fixture.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8085 (head 12c77554c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8085 (reviewed head `12c77554c000bf41d5d560bdbe500c85f2aeb0ea`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/detail-panel.vectors.ts:48` — (failing-input, degraded) Array equality ignores trailing empty slots, allowing an invalid event list to pass.
   - Scenario: For api/change-event/closed, construct changes = ['2', null], then set changes.length = 3. judgeDetailPanel returns passed: true despite expecting exactly two events. Object.keys ignores the extra empty slot. The previous comparison rejected this input; the new comparison should report changes as wrong.
   - Class: live-reproduced (basis: A read-only Node probe invoked the checked-out judge with this exact three-slot array and observed passed: true, wrong: [].)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/record-chart.fixture.ts:291` — (edge-case, degraded) Enlarging small marks leaves stack normalization inconsistent.
   - Scenario: Run a single-record chart with values [\[999, 1]\], two part labels, plot: 100, and expect: {}. The model returns partLengths: [\[1, 0.02]\], lengths: [1], longerSaid: true, and drawnLonger: []. Its marks are now 99.9 and 2 pixels, totaling 101.9 pixels, but normalization still uses 100. Dividing by the actual longest stack gives rounded shares [0.98, 0.02]. Alternatively, preserving the 100-pixel stack requires shrinking the large mark. The added test explicitly requires the inconsistent result.
   - Class: live-reproduced (basis: A read-only Node probe invoked the checked-out fixture with the same input used by the added test and observed these outputs. The inconsistency follows from the new minimum-length clamp without corresponding stack or normalization updates.)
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
