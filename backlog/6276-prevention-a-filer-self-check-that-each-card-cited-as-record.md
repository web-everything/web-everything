---
bornAs: xrv2a0x
kind: story
size: 3
parent: "4075"
status: closed
closedReason: duplicate
closedInto: "6227"
dateClosed: "2026-12-25"
scope: ["we:backlog/x9hf8a0-prevention-a-card-lint-requirement-that-a-card-widening-a-pe.md"]
dateOpened: "2026-10-17"
tags: []
---

# Prevention — A filer self-check that each card cited as 'recorded there' contains the idempotency key or PR re… (from web-everything/web-everything#5554 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:backlog/6279-prevention-a-card-lint-requirement-that-a-card-widening-a-pe.md:19` — A filer self-check that each card cited as 'recorded there' contains the idempotency key or PR reference, run before the PR is opened. That would also catch a scope that points at the cited source cards.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 2 → #5610, finding 3 → #5360.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#5554@387c13cf45cb2e83f0950250be6b1337e4ff52ef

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

Merged into #6227, which carries this card's point.
