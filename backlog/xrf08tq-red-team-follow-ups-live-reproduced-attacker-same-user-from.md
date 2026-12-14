---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/dispatch-lane-io.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#7747 (head 38ae1b00c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7747 (reviewed head `38ae1b00c6f7b2c123e5c1a9a2cb78b901f0d5d9`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/dispatch-lane-io.mjs:1992` — (edge-case, degraded) Zero-padded sentinel PRs bypass fix admission
   - Scenario: Dispatch launchKind='fix', pr='0999998', sessionSlug='fix-0999998' with allowSentinel=false. The session-name minter accepts this input, but neither sentinel check recognizes it. The sink invokes the provider without a GitHub read. The equivalent pr=999998 correctly refuses with smoke-sentinel. Normalize numeric PR identities before sentinel detection, or reject noncanonical representations, so padded fixture identifiers cannot authorize workers.
   - Class: live-reproduced (basis: Executed the actual admission and sink function bodies in isolation with filesystem operations stubbed and an injected provider. Canonical 999998 produced zero provider calls and released its reservation; '0999998' produced one provider call, zero reads, and no refusal. Full-module execution was unavailable because markdown-it is not installed.)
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
