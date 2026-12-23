---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/daemon-rebuild/smoke.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7937 (head 6d2d02f55)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7937 (reviewed head `6d2d02f555b3e73f6a104671c2dca8c0010a751c`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/daemon-rebuild/smoke.mjs:408` — (edge-case, degraded) Budget detection discards genuine confirmation failures
   - Scenario: A initially fails dispatch-dry-run through lock contention; plain main passes; A's confirmation then reports a genuine dispatch code error. If that error contains 'rebuild smoke budget exhausted', the new substring check suppresses it even with time remaining. The probe observed smoke-env-load, no overlay drop, and 2,997,000ms remaining; changing only the error text produced fallback-plain-main and dropped the overlay. A genuine code failure followed by another check exhausting the budget is also suppressed. Completed code failures should remain evidence against the overlay rather than becomin
   - Class: correctness-in-normal-use (basis: Executed the checked-out smokeAndAdopt and real load classifier with injected smoke outcomes and in-memory substitutes for Git, filesystem and state operations. Both failure variants retained the broken overlay; the control dropped it. This is a deterministic classification defect, independent of concurrency or an attacker.)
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
