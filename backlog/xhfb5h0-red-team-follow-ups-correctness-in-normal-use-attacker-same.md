---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/mirror-sync.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, attacker-same-user] from web-everything/web-everything#7928 (head 95d563e86)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7928 (reviewed head `95d563e861421dc27ee652926252ed95a7c54f81`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/mirror-sync.mjs:97` — (edge-case, degraded) The completion check rejects successful packing with a smaller Git batch size.
   - Scenario: Configure maintenance.loose-objects.batchSize=1 in a bare mirror containing 100 loose objects, then run a due sync with a successful fetch. Both maintenance passes can succeed while leaving most original loose objects present. The hardcoded 50,000-object threshold requires all 100 to disappear, so packing is reported as failed and lastPackAt remains unset. Subsequent fetches repeat maintenance instead of honoring packIntervalMs. The completion check should respect the effective batch size or explicitly configure the batch size it assumes.
   - Class: correctness-in-normal-use (basis: This uses a supported Git configuration without concurrency or an attacker. An in-memory probe of the actual syncMirror function with successful smaller-batch outcomes produced mirror-pack-failed and omitted lastPackAt. Real Git maintenance was not executed because this review prohibits filesystem writes.)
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
