---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/data/data.css", "we:src/plateau/types/holds/model.ts", "we:src/plateau/types/holds/records.mjs", "we:src/plateau/types/holds/__tests__/model.test.mjs", "we:src/plateau/types/holds/__tests__/records.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic browser test asserting smaller computed mark size and same-line placement at desktop… (from plateauapp/plateau-app#442 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/data/data.css:162` — Add a deterministic browser test asserting smaller computed mark size and same-line placement at desktop and phone widths, including another page using the shared component.
2. `we:src/plateau/types/holds/model.ts:153` — Add a deterministic boundary test asserting that a confirmed hold remains current at its confirmed day's last moment and becomes overdue immediately afterward.
3. `we:src/plateau/types/holds/records.mjs:245` — In we:scripts/live-adapter-holds.test.mjs, add one test that fills every free-text member of an entry, `confirmed.by` included, with an address and a secret-shaped text, and asserts that neither appears anywhere in the output.
4. `we:src/plateau/types/holds/model.ts:154` — Add a case to 'a hold that was confirmed' in we:holds.test.ts with `until: '2027-03-04'`, the day of the reading, expecting that it is not past its time.
5. `we:src/plateau/data/data.css:162` — Hold the two rules as text in we:src/plateau/data/styles.test.ts, as that file already does for other phone rules, or assert the computed size and single line in the phone browser spec.
6. `we:src/plateau/types/holds/records.mjs:244` — Add a test in we:holds.test.ts that fixes what happens when `by` is missing or is not the one asked, or a producer-side check that refuses such a confirmation. Until then, word the comment as what the file states.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#442@51d01cd4713724acc1eeb55111780f60fe03222b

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
