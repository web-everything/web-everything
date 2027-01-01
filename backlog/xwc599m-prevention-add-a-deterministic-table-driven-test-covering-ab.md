---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-seat-settings.mjs", "we:scripts/settings/review.json", "we:scripts/operations/review-pr.mjs", "we:scripts/lib/__tests__/review-seat-settings.test.mjs", "we:scripts/operations/__tests__/review-pr.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic table-driven test covering absent, invalid, and conflicting values for both a… (from web-everything/web-everything#8289 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-seat-settings.mjs:255` — Add a deterministic table-driven test covering absent, invalid, and conflicting values for both advisory keys.
2. `we:scripts/settings/review.json:3` — Add a deterministic clock-controlled test for successful and quota-held attempts at the cap and across New York midnight.
3. `we:scripts/operations/review-pr.mjs:3155` — Add a case to we:review-fewer-seats.test.mjs where `judge` returns `{summary: 'x'}` without findings on a Claude-built change, and expect blocked-on-infra 0/1. For the whole class, a mutation check in CI on changed boolean conjuncts in we:scripts/operations/review-pr.mjs should require a named failing test for each conjunct.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8289@5a324b7a4596d1949cfb5dc8845bbeaa4961b89e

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
