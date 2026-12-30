---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/review-loop-cli.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8206 (head 645f4f09a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8206 (reviewed head `645f4f09a9b022b6494288ffeaba2d2b576b2acc`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/review-loop-cli.mjs:753` — (edge-case, degraded) Existing live claims never receive the six-hour warning.
   - Scenario: Upgrade with a live claim written by the previous implementation, containing pid, start and token but no claim.at. Leave its filing running beyond six hours. Date.parse(record.claim.at) returns NaN, so the warning condition remains false on every start and the live-claim branch always continues. The new adopt and handOver methods also preserve the missing timestamp. Recovery should warn once for an overdue legacy claim using a migrated or fallback timestamp.
   - Class: correctness-in-normal-use (basis: An isolated read-only probe confirmed that an otherwise identical 24-hour-old live claim satisfies the warning predicate with claim.at and fails it without claim.at. The pre-change claim schema omitted that field; the full recovery loop was not executed.)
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
