---
kind: story
size: 2
status: open
scope: ["we:src/_includes/block-descriptions/record-trend.njk"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8161 (head 49faa28f5)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8161 (reviewed head `49faa28f5e7c9949fff09b43fc3f4dabfee9a109`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/block-descriptions/record-trend.njk:22` — (failing-input, degraded) The new summary rule contradicts the published attribute contract.
   - Scenario: Use values [4, null, 10, 6], label="Calls", summary="Held steady all week", and unit="ms". Both we:src/_data/blocks/record-trend.json:14 and we:custom-elements.json:7609 still specify that summary replaces the last reading. Following that contract omits 6 ms, whereas the changed RD-1 and conformance case require it after the summary. The model witness following the published attribute description fails nameOrder, nameLast, and lastUnit. Update the JSON description and regenerate the manifest so consumers receive the same requirement as the prose and vectors.
   - Class: correctness-in-normal-use (basis: Read-only inspection confirmed the conflicting descriptions in both published contract sources. A Node probe of the changed summary case with the existing omission witness reproduced all three conformance mismatches.)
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
