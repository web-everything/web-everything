---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/org-database/store.mjs", "we:tools/org-database/migrations/0001_organisation_changes.sql", "we:tools/org-database/__tests__/store.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add the deterministic partial-order test to the existing unit gate, covering both placement after named i… (from plateauapp/plateau-app#315 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/org-database/store.mjs` — Add the deterministic partial-order test to the existing unit gate, covering both placement after named items and preservation of unmentioned items' relative order.
2. `we:tools/org-database/migrations/0001_organisation_changes.sql:21` — Add a table-driven test with one private detail per item named in the header (value, path, reason, holder id, document id), each expecting history() to refuse. Then either check the id argument in history() or narrow the sentence to holder ids.
3. `we:tools/org-database/migrations/0001_organisation_changes.sql:64` — Add boundary cases to 'takes a place in a first load only as whole numbers within its length': a length of 1000000 is accepted and 1000001 is refused. More broadly, a mutation run over the CHECK clauses of a migration would catch any clause without a test.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#315@98edff8a1b67ad8b46b7d3b3b9207aa19286926e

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
