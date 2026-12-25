---
bornAs: xn9oy43
kind: story
size: 3
parent: "4075"
status: closed
closedReason: duplicate
closedInto: "6697"
dateClosed: "2026-12-25"
scope: ["we:backlog/4647-consume-the-real-dispatch-cli-outcome-without-releasing-succ.md"]
dateOpened: "2026-10-09"
tags: []
---

# Prevention — Require each acceptance predicate in preparation cards to map to a named planned negative test an… (from web-everything/web-everything#4674 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/4647-consume-the-real-dispatch-cli-outcome-without-releasing-succ.md:55` — Require each acceptance predicate in preparation cards to map to a named planned negative test and observable assertions; implementation should verify that removing the predicate makes that test fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#4674@93aef2150b82793b3a0fea27f8562b20fe22408e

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

## Closed 2026-12-25 (backlog review)

Merged into #6697, which carries this card's point.
