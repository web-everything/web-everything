---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs", "we:docs/agent/delivery-loop.md", "we:skills-src/conveyor/__tests__/reconcile-fix-dispatch-daemon.test.mjs", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a deferred-fix-decision-unsorted case that seeds a cursor so the rotated plan defers [7,1], o… (from web-everything/web-everything#7655 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:2693` — Add a `deferred-fix-decision-unsorted` case that seeds a `cursor` so the rotated plan defers [7,1], or calls `fixDispatchDecision` directly with deferred [7,3,7], and asserts `deferred fix prs: 3,7`. Longer term, a review lens: every ordering or dedupe guarantee needs a test whose input is unsorted and duplicated.
2. `we:skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs:1979` — Add a deterministic PR-open precheck: when the prep's Acceptance has a 'Live proof' section, refuse to open the PR (or require a `live-proof:` PR-body line) unless the named we:proof.md exists. A cheaper interim option is an integration test that runs `tickOnce` or `runReconcileFixDispatchAllRepos` with the real `runReconcileFixDispatch` and asserts that the `fix-decision` line is present.
3. `we:docs/agent/delivery-loop.md:321` — Add a review-lens/check:standards heuristic: each negative guarantee in a docs/agent spec addition ("writes no", "never", "cannot") must cite a named test in the prep's Acceptance list. Separately, add a hermetic assertion that `root` is empty after onTick in the daemon fix-decision describe block.
4. `we:skills-src/conveyor/__tests__/reconcile-fix-dispatch-daemon.test.mjs:60` — Add `log-writes-no-snapshot` to this test file with an observable assertion that processing decision logs invokes no snapshot persistence, and run it in the automated test gate.
5. `we:skills-src/conveyor/__tests__/reconcile-fix-dispatch-daemon.test.mjs:117` — Add a deterministic log-writes-no-snapshot test that spies on snapshot persistence boundaries and asserts zero writes.
6. `we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs:109` — Add a deterministic launched-predicate reject:blank-agent case with agentId set to whitespace, no sessionId, and expected launched equal to an empty array.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7655@e486323ab8c519e8de127153294da7aa3a86cad2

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
