---
kind: story
size: 2
status: open
scope: ["we:.github/workflows/deploy.yml"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from plateauapp/plateau-app#350 (head 4e9f68ddc)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#350 (reviewed head `4e9f68ddcb8fdfe18f7aee8c769bbaa02f28d688`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:.github/workflows/deploy.yml:316` — (edge-case, degraded) The Access check passes while live-data deliveries remain blocked by sign-in.
   - Scenario: Set ACCESS_TEAM_HOST and configure Access bypasses for exactly the paths this check probes, leaving /__plateau/live/capacity, /plan, /reviews and /schedule protected. The lock check passes, but we:send.mjs posts snapshots to those per-kind paths, which return 302 instead of accepting deliveries. The separate /__wip/publish smoke test cannot detect this. Probe each enabled live-data delivery path and require its unauthenticated POST to return 401.
   - Class: live-reproduced (basis: Ran the unchanged lock-step shell with a curl stand-in implementing these exact-path bypasses: it exited successfully while the same stand-in returned 302 for /__plateau/live/capacity. The real sender uses per-kind URLs at we:tools/live-adapters/send.mjs:737, and wrangler.toml enables all four affected kinds.)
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
