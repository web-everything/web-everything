---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/live-region-status.vectors.ts", "we:conformance-vectors/query-refresh.vectors.ts"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8118 (head 77f2617bc)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8118 (reviewed head `77f2617bca00e8055b8bc50952201b2a2cff6388`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/live-region-status.vectors.ts:137` — (edge-case, degraded) Custom-pause cases accept incorrect pauses in the unchecked direction.
   - Scenario: Using the existing model with 400 ms mapped to 0 and 3000 ms mapped to 10000 passes all 41 vectors. The commit appears at 300 ms instead of 550 ms, and at 10150 ms instead of 3150 ms. The shorter-pause case needs a lower bound and the longer-pause case needs an upper bound to reject these incorrect timings.
   - Class: coverage-or-style (basis: Reproduced with read-only Node probes against the exported vectors and virtual-clock fixture. This demonstrates false acceptance by the conformance suite; no production announcer was tested.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/query-refresh.vectors.ts:141` — (failing-input, degraded) The filter-frequency case accepts refreshing twice as often as selected.
   - Scenario: Choose a 120-second interval, then filter. An in-memory mutation of choice-forgotten-while-data-held that resets the interval to 60 seconds passes the entire query-refresh suite. Its two reads during the final 120 seconds are fewer than the original twelve, so fewerReads remains true despite losing the selected frequency. The new case should reject intervals faster than the selected 120 seconds.
   - Class: coverage-or-style (basis: Reproduced by changing only the fixture fault's post-filter interval in memory and evaluating every exported vector with slowestEvery set to 120. This is a conformance coverage gap, without evidence of a production implementation failure.)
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
