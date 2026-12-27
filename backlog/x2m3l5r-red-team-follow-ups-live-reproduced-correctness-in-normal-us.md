---
kind: story
size: 2
status: open
scope: ["we:wip-relay.js"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#366 (head 6d819f30c)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#366 (reviewed head `6d819f30ceb685097d6cf8ebfa3aa0629b35b203`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:wip-relay.js:803` — (edge-case, degraded) Expiry notifications leave expired snapshots displayed on open pages.
   - Scenario: Publish a snapshot, open /wip/epic before its 24-hour expiry, then let the retention alarm delete it. The relay sends t=never, but mountWip ignores that message when a snapshot already exists. The expired titles and items remain displayed; reconnects and subsequent NeverPublished polling errors also preserve them. The main /wip view likewise has no never handler. Expiry should clear the previously displayed snapshot and associated data.
   - Class: live-reproduced (basis: A read-only Node probe executed the actual mountWip function with renderer and timer stubs. After delivering snap followed by never, it confirmed that the unchanged expired snapshot was still passed to rendering. Source inspection confirmed that reconnect and polling paths preserve it.)
   - Also class: correctness-in-normal-use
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
