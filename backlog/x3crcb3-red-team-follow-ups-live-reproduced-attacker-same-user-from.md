---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/land-prevention-card.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#8165 (head 09e6cfc78)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8165 (reviewed head `09e6cfc78d7e34be7ff58d3cb5cb9269f8439ef2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/land-prevention-card.mjs:480` — (security, degraded) Recovery JSON output still exposes raw failure reasons despite the sanitized log line.
   - Scenario: Run --fold-open-singles --json with an eligible prevention-card PR whose git fetch throws Error('db_password=MADE_UP_PROBE_VALUE'). The human-readable line prints only 'unclassified', but foldOpenSingles retains the raw reason in notFolded, and the CLI serializes it to stdout at line 1017. The observed JSON contains the complete password assignment. Serialized recovery failures should use failureKind too.
   - Class: live-reproduced (basis: A read-only probe executed the checked-out foldOpenSingles and runLandPreventionCardCli with injected command responses and unused dependency stubs. It observed the sanitized log followed by JSON containing the raw synthetic credential.)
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
