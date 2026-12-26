---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/codex-usage-ledger.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8088 (head b5c337ccd)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8088 (reviewed head `b5c337ccd9601ac29d8624c1483745444fb3c122`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/codex-usage-ledger.mjs:153` — (edge-case, degraded) Distinct launchd job labels can collapse into the same incorrect starter identity.
   - Scenario: Set XPC_SERVICE_NAME to 'com.we.' + 'x'.repeat(93) + '.build', then append another row with 'com.we.' + 'x'.repeat(93) + '.review', leaving CLAUDE_CODE_SESSION_ID unset. Both labels pass validation, but both serialized rows record only the identical 100-character prefix as startedBy.job. Neither recorded identity names the actual job, and attribution cannot distinguish the two starters. Preserve the complete validated label, or return null when it exceeds an explicit storage limit instead of inventing a truncated identity.
   - Class: live-reproduced (basis: A read-only Node probe invoked appendCodexUsage with injected filesystem callbacks, captured both serialized rows, and asserted that the distinct 106- and 107-character input labels produced identical job identities matching neither input.)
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
