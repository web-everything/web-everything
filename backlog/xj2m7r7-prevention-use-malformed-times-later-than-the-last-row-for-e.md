---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/org-database.test.mjs", "we:tools/org-database/import.mjs", "we:tools/org-database/store.mjs", "we:tools/org-database/__tests__/import.test.mjs", "we:tools/org-database/__tests__/store.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Use malformed times later than the last row (for example '2026-02-01 10:00' and an offset time) and asser… (from plateauapp/plateau-app#315 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/org-database.test.mjs:684` — Use malformed times later than the last row (for example '2026-02-01 10:00' and an offset time) and assert toThrow('constraint failed'). For the class: a check:standards rule that forbids a bare toThrow() on database inserts in scripts/*database*.test.mjs, so each refusal names its guard.
2. `we:tools/org-database/import.mjs:21` — Parse with node:util parseArgs in strict mode, which rejects unknown options and missing values, and add a named test for each of the three cases. For the class: a check:standards rule that flags args.indexOf('--…') parsing in tools/**/*.mjs.
3. `we:tools/org-database/store.mjs` — Add the named partial-order regression test to the existing unit gate, asserting the entire resulting sequence.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#315@9c4b40d9b23b22c41a80ab130f0037824b8c4bf3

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
