---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-extra-seats.mjs", "we:scripts/operations/review-job.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs", "we:scripts/operations/__tests__/review-job.test.mjs"]
dateOpened: "2026-12-03"
tags: []
---

# Prevention — Add a mutation-smoke gate for guard lines that the JSDoc contract names: each || term with a stat… (from web-everything/web-everything#7777 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-extra-seats.mjs:1709` — Add a mutation-smoke gate for guard lines that the JSDoc contract names: each `||` term with a stated refusal reason needs a test that changes only that term.
2. `we:scripts/operations/review-extra-seats.mjs:1852` — Use the same mutation-smoke gate on recovery-guard terms.
3. `we:scripts/operations/review-job.mjs:1379` — Require end-to-end runReviewJob coverage for each new result shape written to the status store.
4. `we:scripts/operations/review-job.mjs:627` — Use the same mutation-smoke gate on admission-guard terms.
5. `we:scripts/operations/review-extra-seats.mjs:1853` — Add a 'head moved' row to the existing `publication rechecks release` and seat-guard `brief equals release set` it.each tables, with readRecoveryHead returning another sha. Add a mutation-style lint (or a review-lens check) requiring each re-proof stage named in a contract docblock to have a matching 'head moved' test row.
6. `we:scripts/operations/review-extra-seats.mjs:1436` — Add an assertion to the brief test that the ruled block sits inside the `fenceUntrusted('findings', …)` delimiters and follows FENCED_DATA_RULE. More durably, add a check:standards rule that flags any `build*Task` brief interpolating stored or model-derived finding text without a `fenceUntrusted` call.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7777@1d80faecb41e13f06f211907c6af6e78f2b6988c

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
