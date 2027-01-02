---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/explorer/sums.test.ts"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Extend the named test with an assertion on the missing-start row's complete displayed note, so adding a t… (from plateauapp/plateau-app#469 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/explorer/sums.test.ts:129` — Extend the named test with an assertion on the missing-start row's complete displayed note, so adding a time or invalid-date placeholder fails deterministically.
2. `we:src/plateau/types/explorer/sums.test.ts:121` — File a gate that requires each bullet of a PR description or card Acceptance to name its test case and assertion. For this case, add an assertion that the row's text holds neither a clock time nor '–'.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#469@8388bb594cbdb82009a088678e8fcc9d6404aeae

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
