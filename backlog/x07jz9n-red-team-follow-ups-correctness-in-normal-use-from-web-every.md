---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/reconcile-core.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8223 (head af57d1c0d)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8223 (reviewed head `af57d1c0d7973fa666e3e9c61f0541864e761d42`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/reconcile-core.mjs:2419` — (edge-case, degraded) Partial-inventory recovery rejects our queued red-team requests because ownership is never populated
   - Scenario: An accepted, same-head PR owned by our bot is queued with a planner-skip block. When open-PR discovery is truncated, we:review-daemon.mjs uses redTeamPartialInventory to recover it through confirmedBlocked. Those rows come from readLiveRedTeamPr, which supplies neither isCrossRepository nor numeric author facts, and this path bypasses stampRequestOwner. The new gate therefore produces not-our-request with owner unknown. Partial recovery subsequently filters that refusal out, so no red team starts despite available capacity. This recovery path should read and attach ownership before replanning, al
   - Class: correctness-in-normal-use (basis: The production reader and recovery call chain establish the missing facts. A read-only probe using the real requestOwner returned unknown for that reader's row shape, while readRequestOwner returned ours for the corresponding REST pull object. Full integration execution was blocked by the checkout's missing markdown-it dependency; no concurrency assumption is involved.)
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
