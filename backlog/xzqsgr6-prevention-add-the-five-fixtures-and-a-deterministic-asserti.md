---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/data/page-words.test.ts", "we:src/plateau/types/plan/views.ts", "we:src/plateau/types/plan/__tests__/views.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add the five fixtures and a deterministic assertion that the tested page set includes all eight promised… (from plateauapp/plateau-app#429 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/data/page-words.test.ts:55` — Add the five fixtures and a deterministic assertion that the tested page set includes all eight promised pages.
2. `we:src/plateau/types/plan/views.ts:245` — Add a deterministic mountDataType integration test asserting current About content after first mount, changed readings, and unmount/remount.
3. `we:src/plateau/types/plan/views.ts:245` — A registry-wide test through mountDataType: for each view with about(), the drawn About text equals view.about() after the first paint.
4. `we:src/plateau/data/page-words.test.ts:55` — Take every registered data type in the test, with a named list of pages not yet done, so that each gap has to be removed on purpose.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#429@df2b6077dc9fa1d71d292fb667a2729e595d917d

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
