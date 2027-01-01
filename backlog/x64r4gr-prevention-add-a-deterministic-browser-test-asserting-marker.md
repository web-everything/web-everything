---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/data/data.css", "we:src/plateau/types/holds/model.ts", "we:src/plateau/types/holds/records.mjs", "we:src/plateau/types/sessions/sessions.test.ts", "we:src/plateau/types/holds/__tests__/model.test.mjs", "we:src/plateau/types/holds/__tests__/records.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic browser test asserting marker font size and shared line placement at desktop and phon… (from plateauapp/plateau-app#442 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/data/data.css:162` — Add a deterministic browser test asserting marker font size and shared line placement at desktop and phone widths.
2. `we:src/plateau/types/holds/model.ts:154` — Add a deterministic boundary test asserting the hold remains active during the confirmed day and becomes overdue when that day ends.
3. `we:src/plateau/types/holds/records.mjs:245` — Add cases to we:holds.test.ts for a confirmation with no `by` and for one by somebody who was not asked, and either show "by nobody named" on the row or ignore the confirmation. A schema check on the held-work list that requires `confirmed.by` would catch the whole class.
4. `we:src/plateau/types/sessions/sessions.test.ts:177` — Add an assertion to the existing phone browser spec on the computed font-size of `.pl-fig-mark` and on the figure staying one line high, and rename the unit test to what it checks.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#442@1ee1a6ed10ba956360bca53dadda9dc7bf16ec43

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
