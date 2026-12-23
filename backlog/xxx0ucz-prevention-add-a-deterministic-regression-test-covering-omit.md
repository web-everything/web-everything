---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/merge-gate-hold-class.mjs", "we:scripts/lib/__tests__/merge-gate-hold-class.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a deterministic regression test covering omitted, false, and true headReviewed values, plus c… (from web-everything/web-everything#7934 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/merge-gate-hold-class.mjs:206` — Add a deterministic regression test covering omitted, false, and true headReviewed values, plus caller-level assertions that unread comments and current-head findings do not grant the new mixed-hold exemption.
2. `we:scripts/lib/merge-gate-hold-class.mjs:206` — Make the fact tri-state or required: an omitted `headReviewed` returns an explicit unknown that each caller must resolve. Add one named test per direct caller for a head with trusted findings and for an unreviewed head. As a class guard, add a `check:standards` rule that rejects a permissive default on a parameter of a hold-excusal function in `we:scripts/lib/merge-gate-hold-class.mjs`.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7934@f941a3e7ccb49c409d4ab5a9b6e70bdf4eb8fe72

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
