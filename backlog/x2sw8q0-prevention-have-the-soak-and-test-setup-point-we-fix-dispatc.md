---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/soak/breaks/fix-push-hold-repair-starvation.mjs", "we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:scripts/conveyor/soak/breaks/__tests__/fix-push-hold-repair-starvation.test.mjs", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Have the soak and test setup point WE_FIX_DISPATCH_KILL_FILE at a temp path, or add a check:stand… (from web-everything/web-everything#7554 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/soak/breaks/fix-push-hold-repair-starvation.mjs:30` — Have the soak and test setup point WE_FIX_DISPATCH_KILL_FILE at a temp path, or add a check:standards rule that a `hermetic: false` readPushHoldOptions must also inject killFile or env.
2. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1824` — Parameterize 'held attempt releases reservation' over all three launch modes (bg, wrapped, borrowed), adding the hold during launch preparation.
3. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:210` — Assert directly on one `readLivePushHold` call (or a `resumeBgSession` call) whose `run` port creates the kill file, and expect `fix-dispatch-killed`.
4. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:189` — Add table cases for a custom hold label, blank or invalid sentinel evidence, and unconfirmed release on resume.
5. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1824` — File a card for a table-driven test over all launch ports (spawnAgent, spawnBorrowed, launchWrapped) that adds a hold during preparation and asserts zero launches and a released claim. Better still, route all three ports through one guarded launch helper and add a check:standards rule that forbids calling them directly.
6. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:210` — File a card to assert on one readLivePushHold call directly: run writes the kill file and returns clean labels, and the result must be fix-dispatch-killed. For the class, add a mutation check on changed guard lines in the gate.
7. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:189` — File a card to add one case with env { WE_FIX_HOLD_LABEL: 'custom' } asserting a hold-label refusal naming that label; a review lens should require a test for each env override a guard reads.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7554@499f6cf1f8343ed5c518e388724aa7e95796cbf2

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
