---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/merge-gate-ci.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7675 (head 7f97c2f79)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7675 (reviewed head `7f97c2f79e9f936e1fed80f47408dd81a534329e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/merge-gate-ci.mjs:328` — (edge-case, degraded) PR-event postprocessing turns the operator hold into a passing required check
   - Scenario: Evaluate an otherwise-passing held PR on pull_request with mergeGate.prEventCandidacyHoldsPass=on, which is enabled in this checkout. The evaluator returns review-hold-labels=hold, but we:merge-gate-check.mjs subsequently calls deferCandidacyHoldsOnPrEvent, which changes that result to skipped-by-policy and returns ok=true. This also happens after hold strips ready-to-merge. The operator hold should remain blocking through postprocessing. Separate drain and merge_group checks still enforce it.
   - Class: live-reproduced (basis: A read-only Node probe loaded the checkout's setting (on, source repo) and invoked the production postprocessor with the evaluator's operator-hold result. It returned ok=true with no blocking results; the same input remained blocked for merge_group.)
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
