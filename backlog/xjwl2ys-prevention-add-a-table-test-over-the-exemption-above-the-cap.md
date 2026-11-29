---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reconcile-core.mjs", "we:scripts/conveyor/review-referral-hold.mjs", "we:scripts/conveyor/__tests__/reconcile-core.test.mjs", "we:scripts/conveyor/__tests__/review-referral-hold.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a table test over the exemption: above the cap, vary one field of referralHoldAutoResolve or… (from web-everything/web-everything#7564 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:scripts/conveyor/reconcile-core.mjs:1837` — Add a table test over the exemption: above the cap, vary one field of referralHoldAutoResolve or the phase per row (including a ruled-findings resume without advisoryOwed) and assert no `referral-hold-resumed` row. As the durable gate, run changed-line mutation checks on dispatch predicates; backlog 8724 (filed in this PR) describes such a check for diagnostic-only predicates and should be widened to cap and dispatch exemptions.
2. `we:scripts/conveyor/review-referral-hold.mjs:729` — Add two rows (untrusted headed note after a trusted headless one, and an untrusted headless note alone) to the marker-leading evidence test. For the class, require an untrusted-author case for each comment-derived predicate, enforced by the same changed-line mutation check.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 3 → #5360, finding 4 → #5473, finding 5 → #5473, finding 6 → #5668.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7564@a57e174fe7bf4aa10243e9dc96c23fabbf16863e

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
