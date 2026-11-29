---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/fix-review-floor.mjs", "we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:scripts/lib/__tests__/fix-review-floor.test.mjs", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — Add a deterministic paired-case test asserting identical panel composition and rigor for marked a… (from web-everything/web-everything#7604 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/fix-review-floor.mjs:5` — Add a deterministic paired-case test asserting identical panel composition and rigor for marked and unmarked threads while asserting the intended model difference.
2. `we:scripts/lib/fix-review-floor.mjs:3` — An end-to-end test that runs review-pr's judge-step request selection with the checked-in we:review.json and a Claude-trailer commit under `--model=opus`, asserting provider and model for every mandatory seat. Then either keep floored PRs' correctness seat on Claude or narrow the stated guarantee.
3. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1682` — Derive `requiresReview` once in `dispatchFix` (OR of the incoming flag and `criticalFixEntry(planned)`, failing closed) for every route, with a table test over all route sources: router, borrow, repeated-finding and none.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7604@8be4a6161a7f231c58527b5bcbd9b1856689f52d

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
