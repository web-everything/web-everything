---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/pass-daemons/pr-merge-watch-signals.mjs", "we:scripts/conveyor/pass-daemons/pr-merge-watch-pass.mjs", "we:scripts/conveyor/pass-daemons/__tests__/pr-merge-watch-signals.test.mjs", "we:scripts/conveyor/pass-daemons/__tests__/pr-merge-watch-pass.test.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Prevention — Add an engine-generated 'verdict set, record effect pending' stage to we:review-signal-run.mjs wi… (from web-everything/web-everything#7833 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/pass-daemons/pr-merge-watch-signals.mjs:101` — Add an engine-generated 'verdict set, record effect pending' stage to `we:review-signal-run.mjs` with a test that states whether it counts.
2. `we:scripts/conveyor/pass-daemons/pr-merge-watch-pass.mjs:52` — Share one validity predicate between the resolver's `valid` and the explicit-settings check, or add a 1440 case to the T12 explicit-settings test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7833@4fe8504e4197e5f054dd8ffaca9e684a25d3c151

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
