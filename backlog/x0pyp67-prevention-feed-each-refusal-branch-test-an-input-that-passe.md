---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/drain-queue-safety.mjs", "we:scripts/lib/enqueue-on-event.mjs", "we:scripts/lib/__tests__/drain-queue-safety.test.mjs", "we:scripts/lib/__tests__/enqueue-on-event.test.mjs"]
dateOpened: "2026-12-10"
tags: []
---

# Prevention — Feed each refusal-branch test an input that passes every other check: here, a valid body with a b… (from web-everything/web-everything#7811 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/drain-queue-safety.mjs:293` — Feed each refusal-branch test an input that passes every other check: here, a valid body with a beforeCommit-only errors array, combined with status 2 or a signal. Better still, add a mutation-testing lens (e.g. Stryker on we:scripts/lib/drain-queue-safety.mjs) to the review checklist for fail-closed parsers.
2. `we:scripts/lib/drain-queue-safety.mjs:263` — Add a T2b badAnswers case with path [...bindingPath.slice(0,5).with(5,'reason')] (an error at nodes[0].reason). Generally, every clause of a compound fail-closed predicate should have one fixture that breaks only that clause (same mutation-testing lens as above).
3. `we:scripts/lib/enqueue-on-event.mjs:368` — Add a T13 case whose reason comes from a real mqSameHeadGuard result (a failed_checks hold with retry evidence) instead of a hand-built hold line. Or have the guard export a non-enumerable `code` that producers pass through, so the summary reads that code rather than re-parsing child text.
4. `we:scripts/lib/drain-queue-safety.mjs:1526` — Default `bindingLog` to the injected `log`, or add a unit test that calls mqSameHeadGuard without bindingLog and asserts where the line goes. A lint flagging new default parameters that write to process.stderr in scripts/lib would catch this class of change.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7811@e254f1f6a3329b62eea41d76b3f9cd58f35289ca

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
