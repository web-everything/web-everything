---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-escalation.mjs", "we:scripts/lib/__tests__/review-escalation.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a humanClearanceLapse table row: a proven bot carrier whose cleared-from marker sits mid-line… (from web-everything/web-everything#7654 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-escalation.mjs:2124` — Add a humanClearanceLapse table row: a proven bot carrier whose cleared-from marker sits mid-line must not become the base. More generally, add a review lens that runs a mutation pass over new gate predicates and treats any surviving guard as a coverage finding.
2. `we:scripts/lib/review-escalation.mjs:2126` — Add a humanClearanceLapse table row, 'inline-marker proven bot carrier on H cannot become B', with lapsed:true and baseCommentId:'IC_original'. More durably, run a mutation-probe gate (for example a Stryker run scoped to exported guard predicates in we:scripts/lib/review-escalation.mjs) in check:standards for trust-chain files, so that a surviving conjunct-deletion fails the lane.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7654@84ca44f8fd5c0bc536e3ed3a7442b898fb6b246c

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
