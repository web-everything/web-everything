---
bornAs: xsubtpo
kind: story
size: 3
parent: "4075"
status: closed
closedReason: duplicate
closedInto: "6322"
dateClosed: "2026-12-25"
scope: ["we:backlog/xhxg1h6-prevention-make-humanreviewonlyhold-take-the-row-reason-and.md"]
dateOpened: "2026-10-13"
tags: []
---

# Prevention — Have the filer fuzzy-match owed-guard file:line and text against open backlog cards that share th… (from web-everything/web-everything#5036 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/6011-prevention-make-humanreviewonlyhold-take-the-row-reason-and.md:16` — Have the filer fuzzy-match owed-guard file:line and text against open backlog cards that share the same parent and scope, and link or skip when one exists. Dedupe within a verdict too.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#5036@0edf894179985a791e44b7bac7c79e618c72be4c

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
