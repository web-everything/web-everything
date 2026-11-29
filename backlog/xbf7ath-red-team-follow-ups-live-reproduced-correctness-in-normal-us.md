---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/gh-throttle.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7644 (head 8b0e7c5d6)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7644 (reviewed head `8b0e7c5d6581bc97bcafa1850761d496b682e739`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/gh-throttle.mjs:2789` — (edge-case, degraded) Passthrough budget probes are omitted from the new telemetry counters
   - Scenario: Wrap runGhCliPassthrough(['api','repos/example/example/pulls']) with withGhObservation(trace.gh), disable cost-header capture, and return a primary rate-limit error without reset headers. The fallback executes ['api','rate_limit','--jq','.resources.core'] directly. A probe returning remaining=1 produced two command executions but proofLogical=0 and proofAttempts=0. These should both be 1, with the probe duration recorded separately. The equivalent runGhSync sequence correctly reports both counters as 1.
   - Class: live-reproduced (basis: Reproduced through the production passthrough function using its injected spawn seam and in-memory trace records. No GitHub request was made. A matching runGhSync control confirmed the accounting difference; the published protocol explicitly includes auxiliary budget-proof reads.)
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
