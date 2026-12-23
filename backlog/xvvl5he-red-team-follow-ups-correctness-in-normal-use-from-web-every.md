---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/mirror-sync.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7928 (head 77aab3baa)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7928 (reviewed head `77aab3baa78ed42c4c47159e3b4c34d5317d1ea8`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/mirror-sync.mjs:87` — (edge-case, degraded) The success check assumes Git's configurable batch size is always 50,000.
   - Scenario: Configure maintenance.loose-objects.batchSize=64 and start with 1,000 unpacked loose objects. Both maintenance commands succeed, but only 64 original loose files disappear. The check requires all 1,000 to disappear, emits mirror-pack-failed, and leaves lastPackAt unset. The next fetch repeats maintenance instead of respecting the six-hour interval. The check should account for Git's effective batch size or explicitly enforce its assumed size.
   - Class: correctness-in-normal-use (basis: Git's installed manual documents batchSize as configurable. An in-memory filesystem probe of the actual syncMirror implementation, with a runner implementing those documented Git semantics, reproduced failure events and four maintenance calls across two successful fetches. No real-Git mutation was performed.)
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
