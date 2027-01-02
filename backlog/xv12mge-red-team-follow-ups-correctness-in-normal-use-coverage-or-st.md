---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/reconcile-core.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8385 (head de610c77c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8385 (reviewed head `de610c77c562dc25ac40786334ccf488d843c803`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/reconcile-core.mjs:614` — (edge-case, degraded) A query string on a verified Actions URL prevents the ci-heal handoff.
   - Scenario: A queued BLOCKED PR has a long-cancelled required build at https://github.com/o/r/actions/runs/200/job/11?pr=7, an older green build that finished later, and confirmed retry budget 1 against cap 1. resolveCheckOrigin accepts and verifies that URL, but blockedCancelledHealRollup requires exact equality with the bare URL and drops the cancelled check. The planner therefore emits cap-exhausted and an operator handoff instead of the promised guarded ci-heal. Match the verified repository/run/job identity regardless of the supported URL suffix.
   - Class: correctness-in-normal-use (basis: Query-bearing Actions URLs are explicitly supported by resolveCheckOrigin and covered elsewhere in we:ci-queue-watch.test.mjs. An isolated probe of the verbatim new helper returned the required cancellation for the bare URL but an empty rollup with ?pr=7. Full planner execution was blocked by missing checkout dependencies; the cap-exhausted consequence follows directly from the new branch.)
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
