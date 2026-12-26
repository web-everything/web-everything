---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/8684-ui-requirements-carried-from-closed-wip-cards.md"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic readiness gate requiring each behavioral guarantee to map to a repository-qua… (from web-everything/web-everything#8115 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/8684-ui-requirements-carried-from-closed-wip-cards.md:159` — Add a deterministic readiness gate requiring each behavioral guarantee to map to a repository-qualified file, named planned case and observable assertion. Proposed cases in plateau:tests/e2e/wip-readiness.spec.ts: live_link_resolves_after_data_arrives, phone_view_allows_zoom, phone_view_has_no_horizontal_overflow and navigation_between_work_views; assert the resolved item, permitted zoom, viewport overflow bounds and destination views respectively.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8115@725983bdc0f8323050c9379f61ce6beda2eb917c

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
