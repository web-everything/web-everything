---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/trim-log.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [theoretical-race] from web-everything/web-everything#8094 (head af0cd8007)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8094 (reviewed head `af0cd8007a6585f8c54dfd7c90693b4c3d651188`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/trim-log.mjs:57` — (security, degraded) The final chmod can grant group permissions already revoked from the original log.
   - Scenario: Start with an oversized 0640 log. After the first changed() check, tighten the original to 0600 immediately before fchmodSync(target, rights). The temporary file becomes 0640 while containing retained log data. The second check aborts and removes it, but group access existed temporarily. The added test exercises this ordering without checking temporary permissions. Revoked permissions should not be restored even temporarily.
   - Class: theoretical-race (basis: A read-only, in-memory filesystem probe reproduced original permissions 0600 alongside temporary permissions 0640, followed by cleanup without rename. Actual disclosure additionally requires concurrent permission tightening and a group reader able to traverse the containing directory during this interval; no live cross-user disclosure was demonstrated.)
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
