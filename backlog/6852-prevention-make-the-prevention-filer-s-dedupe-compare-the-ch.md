---
bornAs: xnu251a
kind: story
size: 3
parent: "4075"
status: closed
closedReason: duplicate
closedInto: "6322"
dateClosed: "2026-12-25"
scope: ["we:backlog/xo12t0v-prevention-add-a-check-standards-rule-that-fails-on-any-back.md"]
dateOpened: "2026-10-17"
tags: []
---

# Prevention — Make the prevention filer's dedupe compare the check:standards rule subject (for example 'TODO in… (from web-everything/web-everything#5529 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:backlog/6225-prevention-add-a-check-standards-rule-that-fails-on-any-back.md:13` — Make the prevention filer's dedupe compare the check:standards rule subject (for example 'TODO in active card', 'Acceptance cites test file+name') instead of the exact wording, or have the filer fold sibling findings into one card per rule. Until then, the planned card-lint rules should be the single owner of these two rules.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 2 → #5473.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#5529@f027cc84ef3233044d0aa6065a6410af7e6e31cc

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

Merged into #6322, which carries this card's point.
