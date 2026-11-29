---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/main-staleness.mjs", "we:scripts/conveyor/run-scorecard-store.mjs", "we:scripts/lib/__tests__/main-staleness.test.mjs", "we:scripts/conveyor/__tests__/run-scorecard-store.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a deterministic regression test retaining the production cleanliness adapters, with untracked… (from web-everything/web-everything#7622 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/main-staleness.mjs:274` — Add a deterministic regression test retaining the production cleanliness adapters, with untracked runtime files, and assert successful ordinary dispatch plus the alert.
2. `we:scripts/conveyor/run-scorecard-store.mjs:45` — Add a deterministic check that diffs reviewSandboxClosure() against a checked-in allow/deny manifest of security-policy modules. A closure change must add each such file to the review path explicitly or acknowledge it as off-path. Also add a named test in we:review-dispatch.test.mjs asserting isReviewCodePath for we:protected-path-floor.mjs and the verdict-recording modules, or recording their deliberate exclusion.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7622@d2dd81098cf98ed14d9948c9334b2e20e1960c38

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
