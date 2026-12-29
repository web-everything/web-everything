---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/observed.ts"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#8178 (head 684731fd3)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8178 (reviewed head `684731fd3d31ecd9c9ea03c3664240be4034ff8b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/observed.ts:60` — (edge-case, degraded) Reusing a cached object bypasses the new 100-level depth limit.
   - Scenario: Build shared by wrapping 0 in 99 single-element arrays. takeOver({value: [shared, [shared]\]}, ['value']) accepts this 101-level value because the second reference returns its cached copy without checking its descendants at their new depth. Reversing the input to [\[shared], shared] correctly rejects it. Both inputs should be rejected under the documented 100-level limit. A separate probe also accepted a 301-level chain assembled from previously cached arrays.
   - Class: live-reproduced (basis: Read-only Node probes against the checked-out we:conformance-vectors/observed.ts reproduced acceptance at depths 101 and 301, and rejection of the reordered 101-level input.)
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
