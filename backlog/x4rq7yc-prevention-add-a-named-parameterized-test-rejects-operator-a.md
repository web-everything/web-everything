---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/standing-ruling-mark.mjs", "we:scripts/lib/__tests__/comment-accounts-wiring.test.mjs", "we:scripts/lib/review-escalation.mjs", "we:scripts/merge-ai-prs.mjs", "we:scripts/conveyor/__tests__/standing-ruling-mark.test.mjs", "we:scripts/lib/__tests__/review-escalation.test.mjs", "we:scripts/__tests__/merge-ai-prs.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a named parameterized test, 'rejects operator authors and editors with missing or mismatched… (from web-everything/web-everything#8172 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/standing-ruling-mark.mjs:95` — Add a named parameterized test, 'rejects operator authors and editors with missing or mismatched account numbers', to both web-everything/web-everything:we:scripts/conveyor/__tests__/auto-round-grant.test.mjs and web-everything/web-everything:we:scripts/conveyor/__tests__/exit-continue-ledger.test.mjs. Assert ok is false for each case and run these tests in CI; reverting isOperator to login-only authorization should redden them.
2. `we:scripts/conveyor/standing-ruling-mark.mjs:35` — Add a shared it.each over verifyStandingRuling, verifyExitContinueRuling and verifyPreviewDelegation. Give it {login:'chalbert'} and {login:'chalbert', __typename:'User', databaseId:1} as author, and as editor where edits are allowed, and expect ok:false. As a gate, add a check:standards rule that each exported verify*Ruling/Delegation function is listed in that impostor table.
3. `we:scripts/lib/__tests__/comment-accounts-wiring.test.mjs:14` — Extend we:scripts/lib/__tests__/comment-accounts-wiring.test.mjs with one impostor row per call site. As a deterministic gate, add a check:standards rule that a script calling enrichPrsWithCompleteComments on a `--json comments` read must pass `accounts`, or be on an explicit exemption list.
4. `we:scripts/lib/review-escalation.mjs:35` — Add a parity test that runs both definitions over one table of authors (bot, operator, impostor number, missing number), or move the predicate into we:marker-authorship.mjs, which both modules already import without a cycle.
5. `we:scripts/merge-ai-prs.mjs:7000` — Add a check:standards rule that flags any `--json` field list containing `comments` whose result reaches a marker-authorship reader without withCommentAccounts or readCompletePrComments, with a listed exemption for the remaining cases.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8172@191af0a749a27ab050beb4d96a4dc8e01e0f5890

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
