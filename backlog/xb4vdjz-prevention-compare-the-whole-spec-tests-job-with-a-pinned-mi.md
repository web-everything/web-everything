---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/urgent-verify-marker.mjs", "we:scripts/operations/__tests__/urgent-verify-marker.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Compare the whole spec-tests job with a pinned mirror object in ciRequiredJobs, and add an urgent… (from web-everything/web-everything#7961 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/urgent-verify-marker.mjs:349` — Compare the whole spec-tests job with a pinned mirror object in ciRequiredJobs, and add an urgent-verify test that changes each field (steps, matrix, env, continue-on-error) and expects unreadable-ci-gates. File it as a required step before any merge group may use the light tier.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7961@ed2d4ce33196e95b3ea8c2c75359ce1381ab25cc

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
