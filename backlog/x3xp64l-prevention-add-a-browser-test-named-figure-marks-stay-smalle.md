---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/sessions/sessions.test.ts", "we:src/plateau/types/holds/records.mjs", "we:src/plateau/types/holds/__tests__/records.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a browser test named “figure marks stay smaller and beside their figures” that checks computed font s… (from plateauapp/plateau-app#442 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/sessions/sessions.test.ts` — Add a browser test named “figure marks stay smaller and beside their figures” that checks computed font sizes and rendered line positions at desktop and phone widths.
2. `we:src/plateau/types/holds/records.mjs:244` — Add a case to we:holds.test.ts with a confirmation by a name outside `confirm.by` and one beyond `confirm.atMost`, and have the row or sheet say that the confirmation is outside the rule. Or reword the comment so that it claims only a date that can be read.
3. `we:src/plateau/types/sessions/sessions.test.ts:176` — Add a check to the phone browser spec that compares the computed font size of `.pl-fig-mark` with its figure and that both stand on one line.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#442@eaf19ffab6cdf3ff2904b1d9bf02f48ac20120be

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
