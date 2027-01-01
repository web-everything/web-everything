---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/data/data.css", "we:src/plateau/types/holds/model.ts", "we:src/plateau/types/holds/__tests__/model.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a named browser regression test asserting smaller computed font size and single-line rendering of mar… (from plateauapp/plateau-app#442 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/data/data.css:162` — Add a named browser regression test asserting smaller computed font size and single-line rendering of marked figures at desktop and phone widths.
2. `we:src/plateau/types/holds/model.ts:154` — Add a case confirmed to the day of NOW (2027-03-04) to the it.each in "a hold that was confirmed". For the class: a mutation check in CI on changed date-boundary lines, which fails when no test reddens.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#442@6b32361e8fddccf2a25ec8f71a7ed47a0c026e31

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
