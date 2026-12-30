---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/pr-state-io.mjs", "we:scripts/merge-ai-prs.mjs", "we:scripts/lib/__tests__/pr-state-io.test.mjs", "we:scripts/__tests__/merge-ai-prs.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic query-contract test covering both pagination paths and asserting the author t… (from web-everything/web-everything#8198 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/pr-state-io.mjs:97` — Add a deterministic query-contract test covering both pagination paths and asserting the author type and User/Bot databaseId selections.
2. `we:scripts/merge-ai-prs.mjs:7453` — Extract the actor decision into an exported pure function that takes the events list. Add a named test with the operator account, a foreign account number under the operator login, and a login-only actor. For the class, add a check:standards rule that each call of `isOperatorAuthored` or `carriesAccount` outside we:marker-authorship.mjs sits in an exported function named by a test.
3. `we:scripts/lib/pr-state-io.mjs:97` — Extend we:login-decision-scan.test.mjs so that any GraphQL `author`, `editor`, `enqueuer`, `actor`, `creator` or `user` selection containing `login` must also select `databaseId` for Bot and User. That deterministic scan covers every query at once.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8198@cc38c40ee93f24b70af8fcf662ef5fb09e745320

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
