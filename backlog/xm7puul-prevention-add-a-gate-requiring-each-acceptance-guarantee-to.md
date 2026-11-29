---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reconcile-pass.mjs", "we:scripts/conveyor/__tests__/reconcile-pass.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — Add a gate requiring each acceptance guarantee to reference a named test or operational check; im… (from web-everything/web-everything#7449 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `(no file cited)` — Add a gate requiring each acceptance guarantee to reference a named test or operational check; implement the one-hour log-count check with an explicit threshold.
2. `we:scripts/conveyor/reconcile-pass.mjs:2296` — Detect the same character set gh refuses (all C0 controls except \t\n\r, plus C1 U+0080–U+009F) in one constant exported from we:gh-ci-log.mjs. Add a parametrized test in we:ci-log-unreadable.test.mjs that runs each class through all four reader modes.
3. `we:scripts/conveyor/reconcile-pass.mjs:2296` — Card lint: Acceptance items prefixed 'Live:' must be routed to a post-land verification step or a soak monitor instead of being counted as test-backed.
4. `(no file cited)` — Add a validation gate requiring every Acceptance item to reference a named test or operational check, with an explicit observation window and threshold for live metrics.
5. `(no file cited)` — Add a deterministic acceptance checklist gate requiring each guarantee to reference a named test or planned operational check, including its observable assertion; this guard needs a future backlog item.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7449@e0d5afa74cdbac4e4bb709636e2ecfe6fee8525e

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
