---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/ci-timings-refresh.yml"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Give the baseline fixture a non-empty integration map and add 'changed integration value' and 'dr… (from web-everything/web-everything#7935 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/ci-timings-refresh.yml:195` — Give the baseline fixture a non-empty integration map and add 'changed integration value' and 'dropped integration entry' rows to the refusal table in we:scripts/ci/__tests__/ci-timings-refresh-workflow.test.mjs. To cover the class, derive the preserved-section cases by iterating every baseline key except unit, so a new section cannot be added without a refusal test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7935@e5a7a34e2fb9e1b24ef9a21713bd1bdab135cc20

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
