---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/record-chart-harness-contract.md"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8358 (head 6d236ea25)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8358 (reviewed head `6d236ea25210410185fd28376833cd0f19bf7982`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/record-chart-harness-contract.md:61` — (edge-case, degraded) Fresh-page comparison falsely rejects independently generated identifiers
   - Scenario: Run a-hidden-number-keeps-its-partial-count-back-bars with values 80, 207, 100 and the second value hidden. A compliant chart generates an SVG identifier using randomUUID. The probe produced clip-c0958328-f866-48ad-af21-ab120736eb61, which incidentally contains 207. On the clean comparison page, an independently generated identifier is clip-22b6ebb7-69a7-4a73-a39a-cc4b16affdff. The new rule counts the disappeared 207 as a hidden-value leak, rejecting the chart despite neither identifier depending on hidden input. Independently generated identifiers should remain permissible when they change be
   - Class: correctness-in-normal-use (basis: A dependency-free Node randomUUID probe produced these identifiers without using the hidden value. The false rejection follows from the new contract's requirement that the numeric match persist at the same place on a fresh page; no browser driver execution is claimed.)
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
