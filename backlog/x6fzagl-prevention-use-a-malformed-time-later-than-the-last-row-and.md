---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/org-database.test.mjs", "we:tools/org-database/store.mjs", "we:tools/org-database/migrations/0001_organisation_changes.sql", "we:tools/org-database/__tests__/store.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Use a malformed time later than the last row and assert the message, e.g. toThrow('constraint failed'). F… (from plateauapp/plateau-app#315 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/org-database.test.mjs:668` — Use a malformed time later than the last row and assert the message, e.g. toThrow('constraint failed'). For the class: a lint rule that forbids an argument-less toThrow() on database refusals in scripts/*.test.mjs.
2. `we:tools/org-database/store.mjs:197` — Refuse a '/id' value that differs from the `document` column, by a table CHECK or in readDocument, with a named test; and add the rule to the BINDING text for the write step.
3. `we:tools/org-database/migrations/0001_organisation_changes.sql:21` — Pass the requested id through withoutPrivateDetails in history() with a named test, or narrow the comment to author and decider ids.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#315@5d655cf56ad749da2a394f58d59fa8dbaa9e19ed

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
