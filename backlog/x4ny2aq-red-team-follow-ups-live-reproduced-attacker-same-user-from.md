---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/advisory-fix-mark.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#8176 (head 14ecc438f)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8176 (reviewed head `14ecc438f9fc29750c63b9edffd905a390529315`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/advisory-fix-mark.mjs:135` — (edge-case, degraded) A whitespace edit refunds an already-counted advisory repair
   - Scenario: Complete two ordinary advisory episodes, then record an overtaken repair for a third note using buildOvertakenRepairComment. The counter returns 3. Append a newline to that third advisory comment, preserving its ID, author and timestamp: the counter now returns 2 because advisoryNoteKey hashes the mutable body. This reopens repair budget at the default cap. A formatting-only edit should preserve the completed repair count.
   - Class: live-reproduced (basis: A read-only Node probe executed the exported key, record-builder and counter functions and observed the count fall from 3 to 2. Unrelated import branches were substituted in memory because checkout dependencies were unavailable; the counting implementation and trusted-author check were unchanged.)
   - Also class: attacker-same-user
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
