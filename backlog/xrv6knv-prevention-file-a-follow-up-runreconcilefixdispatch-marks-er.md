---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/orphan-fix-round.mjs", "we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs", "we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:backlog/xr8p5n3-pin-orphan-ledger-and-holder-guarantees.md", "we:backlog/xs7m4q2-select-soak-wrappers-for-changed-scenarios.md", "we:backlog/xt6h9k4-redact-orphan-ledger-errors-before-public-comments.md", "we:backlog/xv3d8j5-isolate-orphan-attempt-roots-in-test-harnesses.md", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — File a follow-up: runReconcileFixDispatch marks errors thrown before the per-entry loop with laun… (from web-everything/web-everything#7601 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:scripts/conveyor/orphan-fix-round.mjs:581` — File a follow-up: runReconcileFixDispatch marks errors thrown before the per-entry loop with launchNotStarted:true, and defaultRedispatch turns that into a retryable not-done. Add a named test where a stale-main refusal leaves pending:false, confirmed:0.
2. `we:scripts/conveyor/orphan-fix-round.mjs:432` — Backlog card xr8p5n3, added in this PR, already specifies the named cases: a valid padded ledger with a bytes-read assertion, a wrong resource, and both sides of the max. Include the version check and the pre-verdict and untrusted marker cases. This is filed, not yet an existing gate.
3. `we:scripts/conveyor/orphan-fix-round.mjs:404` — Backlog card xr8p5n3, added in this PR, already specifies foreign host, foreign namespace, missing stamp and mismatched owner/path cases. This is filed, not yet an existing gate.
4. `we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs:83` — Backlog card xv3d8j5, added in this PR, already covers refusing or redirecting the default attemptRoot under test. This is filed, not yet an existing gate.
5. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1929` — Add a dispatchFix case with wrapFix:true whose launchWrapped returns a refusal and assert launchUncertain is empty; in preps, require one named case per disjunct of a launch-proof predicate.
6. `we:backlog/xr8p5n3-pin-orphan-ledger-and-holder-guarantees.md:14` — Add named planned cases in we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs for each predicate, including a valid padded ledger and requested-byte assertions; enforce acceptance-to-test mappings with a deterministic card-validation gate.
7. `we:backlog/xt6h9k4-redact-orphan-ledger-errors-before-public-comments.md:14` — Name planned cases in we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs with full posted-body and local-diagnostic assertions, and require named mappings through a deterministic card-validation gate.
8. `we:backlog/xv3d8j5-isolate-orphan-attempt-roots-in-test-harnesses.md:11` — Enforce scratch coordination roots at the shared test/replay boundary and add a negative default-root regression gate; this is filed in xv3d8j5.
9. `we:backlog/xs7m4q2-select-soak-wrappers-for-changed-scenarios.md:14` — Add deterministic selector-to-shard regression tests and require named test mappings for acceptance guarantees; selector work is filed in xs7m4q2.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 7 → #5473, finding 9 → #5473.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7601@8e090af3c7738e4095c2ab68f6215939a41f65f8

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
