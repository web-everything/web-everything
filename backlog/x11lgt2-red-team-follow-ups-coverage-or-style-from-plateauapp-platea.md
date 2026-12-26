---
kind: story
size: 2
status: open
scope: ["we:.github/workflows/deploy.yml"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [coverage-or-style] from plateauapp/plateau-app#350 (head a1142f429)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#350 (reviewed head `a1142f429764a149b809feb0fb2e1aa7dfa653e0`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:.github/workflows/deploy.yml:316` — (edge-case, degraded) Access checks omit the actual per-kind live-data delivery paths
   - Scenario: Set ACCESS_TEAM_HOST and configure Access with exact-path bypasses for the checked delivery endpoints, manifest and icons, leaving /__plateau/live/capacity protected. The gate check, lock check and WIP smoke publish can all pass, but the live sender's authenticated POST to /__plateau/live/capacity receives a sign-in redirect and capacity updates stop. The check should also require 401 without credentials on each configured LIVE_KINDS delivery path.
   - Class: coverage-or-style (basis: The workflow probes /__plateau/live and /__plateau/live/keep, while we:tools/live-adapters/send.mjs sends records to /__plateau/live/&lt;kind&gt;. Capacity is enabled in wrangler.toml. This verification gap requires the described Access configuration; no current production failure was observed.)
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
