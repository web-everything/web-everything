---
kind: story
size: 2
status: open
scope: ["we:live-hosted.js"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [attacker-same-user] from plateauapp/plateau-app#357 (head e63b47688)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#357 (reviewed head `e63b476888f5622390c907216d41c3cfb7a99bcb`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:live-hosted.js:234` — (failing-input, degraded) The totals-only gate accepts aggregates that expose a single session.
   - Scenario: With usage enabled and LIVE_SESSION_LINES unset, submit a day with sessions=5 and model groups GPT with sessions=1,in=123,out=123,cache=0 and Claude Sonnet with sessions=4,in=377,out=377,cache=0. Set day totals to in=500,out=500,cache=0 and the other splits to matching five-session totals. The in-memory server returned 204 and subsequently returned both model groups through /v1/usage with status 200, exposing the lone GPT session’s exact usage. The new check validates field names but misses the documented suppression of nonzero sums backed by fewer than five sessions. It should reject those ag
   - Class: attacker-same-user (basis: Reproduced using the repository’s in-memory PlateauLive harness. The public delivery route requires an authorized writer key, and the stock sender enforces the five-session rule. This therefore requires an owner-controlled modified or faulty writer; it is not an anonymous write vulnerability.)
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
