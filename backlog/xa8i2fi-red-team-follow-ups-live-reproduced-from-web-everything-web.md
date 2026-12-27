---
kind: story
size: 2
status: open
scope: ["we:scripts/ci/fetch-main-history.sh"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced] from web-everything/web-everything#8147 (head 79cb1cfa7)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8147 (reviewed head `79cb1cfa7962b6b1bc95b6a5d8e36239093a9e73`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `scripts/ci/fetch-main-history.sh:142` — (edge-case, degraded) Fractional timeout overrides now abort before retrying.
   - Scenario: Set MAIN_FETCH_TIMEOUT_SECONDS=0.5 and let the first fetch fail transiently while the second would succeed. GNU timeout accepts 0.5, but the new shell arithmetic evaluates attempt_cap as an integer and exits with an invalid arithmetic operator error. The script should preserve support for this previously accepted timeout value and retry within the remaining budget.
   - Class: live-reproduced (basis: Executed the production script with mocked transport, clock and sleep: the default retried successfully, while the fractional override exited with status 1 after the first failure. Separately verified that the installed timeout accepts 0.5. Current workflow callers use the integer default; this regression affects callers supplying fractional overrides.)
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
