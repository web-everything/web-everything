---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/merge-gate-ci.test.mjs", "we:scripts/lib/review-escalation.mjs", "we:docs/agent/platform-decisions.md", "we:scripts/lib/__tests__/review-escalation.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a review-lens rule: when a doc names one outcome, the test asserting it must not take a list… (from web-everything/web-everything#7654 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/merge-gate-ci.test.mjs:1664` — Add a review-lens rule: when a doc names one outcome, the test asserting it must not take a list of alternative statuses. A check:standards lint could flag `expect([...]).toContain(x.status)` in gate tests next to a decision entry that names one status.
2. `we:scripts/lib/review-escalation.mjs:2126` — Add a humanClearanceLapse table row that stubs humanClearanceStates, or uses a mechanicalCarry setting, so a cleared non-operator state at the live head has none of the excluded markers, and assert lapsed:true. More generally, a review lens or check:standards rule that each conjunct of a trust predicate has a row that goes red when that conjunct alone is removed.
3. `we:docs/agent/platform-decisions.md:5468` — Add a deterministic entrypoint regression test for the explicit pass-wide waiver with lapsed clearance, paired with an otherwise identical unwaived case.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7654@0243322ccee62feb931796eb780487633e2f0a94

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
