---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-table.fixture.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8125 (head bac493919)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8125 (reviewed head `bac4939191b2121eaca37ce8d7aecad0386bddc2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-table.fixture.ts:101` — (edge-case, degraded) An empty absence list incorrectly makes a decoration missing.
   - Scenario: Take element/a-decoration-needs-no-words and give its mark column absences:[\[]\]. runVector changes whyNot from [] to ['none'], although the empty list supplies no reason. The decoration should remain exempt from missing-value wording. Boolean([]) incorrectly sets reasonGiven and forces an empty value into the ordinary missing-value path.
   - Class: live-reproduced (basis: Directly compared the checked-out model with omitted absences and with absences:[\[]\]; the otherwise identical decoration produced [] and ['none'] respectively. The failure is in the conformance model.)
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
