---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/remote-fallback-log.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7794 (head 5f9def332)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7794 (reviewed head `5f9def332a643f4b93b1a3923ca2ad10ea74713a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/remote-fallback-log.mjs:49` — (failing-input, degraded) Invalid remote configuration is hidden as intentional local execution.
   - Scenario: Set platform remote settings to enabled=true and manifest="typo". resolveAdmissionPolicy disables remote execution and decideRemote returns "remote.enabled=false (platform (invalid remote.manifest; local execution required))". The new normalization converts this failure into local-remote-disabled, so summarize reports real=0 and topReal=null. Invalid hosts and nonboolean enabled values behave identically. These configuration failures should remain real fallback causes; only deliberate remote disablement should become advisory.
   - Class: live-reproduced (basis: A read-only Node probe exercised the actual resolveAdmissionPolicy, decideRemote, normalizeFallbackReason, and summarize functions. For each invalid configuration, the original reason produced real=1; the normalized reason produced advisory=1, real=0, and topReal=null.)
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
