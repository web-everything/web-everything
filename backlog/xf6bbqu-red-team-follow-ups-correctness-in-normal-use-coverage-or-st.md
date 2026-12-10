---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/__tests__/daemon-rebuild-audited-tip.test.mjs"]
dateOpened: "2026-12-10"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#7812 (head caf997e3c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7812 (reviewed head `caf997e3ca63f243abcc4996e91c67a1458d662b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/__tests__/daemon-rebuild-audited-tip.test.mjs:84` — (edge-case, degraded) The new fixture rejects valid settings paths when the checkout directory contains spaces.
   - Scenario: Run the new tests from a checkout such as '/tmp/we checkout'. The allowlist uses URL.pathname, producing '/tmp/we%we:20checkout/scripts/lib/daemon-rebuild-settings.json', while resolveOverlayFollowTip reads the decoded filesystem path. readInput records that legitimate read as unexpected, causing the teardown assertion to fail in all three tests. Convert the URL with fileURLToPath so the settings read maps to the fixture.
   - Class: correctness-in-normal-use (basis: A read-only Node probe reproduced the encoded-versus-decoded path mismatch and the resulting unexpected-input failure. Source inspection confirms the production reader constructs its path using fileURLToPath. Full Vitest execution was unavailable because dependencies are absent.)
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
