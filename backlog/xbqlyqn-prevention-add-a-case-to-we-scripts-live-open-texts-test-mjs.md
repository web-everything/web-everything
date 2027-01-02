---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:wrangler.toml"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a case to we:scripts/live-open-texts.test.mjs that pins the decision for a refusals record with x-not… (from plateauapp/plateau-app#456 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:wrangler.toml:67` — Add a case to we:scripts/live-open-texts.test.mjs that pins the decision for a `refusals` record with `x-notedOnly` above 0: either it may leave, with the reason written beside it, or the count is dropped in openLeave and refused by openFits.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#456@f296adbdc6b86f7e72d2cdced873cfeaf42ad367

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
