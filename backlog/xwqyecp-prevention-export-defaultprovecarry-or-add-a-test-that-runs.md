---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/merge-gate-ci.mjs", "we:scripts/lib/card-only-head-move.mjs", "we:scripts/lib/numbering-carry.mjs", "we:scripts/lib/__tests__/merge-gate-ci.test.mjs", "we:scripts/lib/__tests__/card-only-head-move.test.mjs", "we:scripts/lib/__tests__/numbering-carry.test.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Prevention — Export defaultProveCarry, or add a test that runs evaluatePrGates without injecting proveCarry in… (from web-everything/web-everything#7785 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/merge-gate-ci.mjs:101` — Export defaultProveCarry, or add a test that runs evaluatePrGates without injecting proveCarry in a temporary repo with a shadow `refs/tags/origin/main`, and assert the ref passed to git. A cheaper durable gate: a check:standards rule that fails on the string literal 'origin/main' used as a mainRef value in scripts/lib/*carry*.mjs and we:scripts/lib/merge-gate-ci.mjs.
2. `we:scripts/lib/card-only-head-move.mjs:14` — Run the same check:standards rule repo-wide against `mainRef = 'origin/main'` and `mainRef: 'origin/main'` literals, or export one MAIN_REF constant from a shared module and require carry callers to import it.
3. `we:scripts/lib/merge-gate-ci.mjs:101` — Add a merge-gate-carried-approval case that creates `refs/tags/origin/main` at a stale commit and expects defaultProveCarry to still carry. Also export a shared `REMOTE_MAIN_REF` constant and add a check:standards rule that rejects a bare `'origin/main'` literal in the carry-proof modules.
4. `we:scripts/lib/numbering-carry.mjs:323` — Add a check:standards rule that flags `mainRef = 'origin/main'` or `mainRef: 'origin/main'` in non-test files under scripts/lib and scripts/operations, plus a backlog card to pin the remaining carry and skip callers.
5. `we:scripts/lib/merge-gate-ci.mjs:101` — Add the named regression test in we:scripts/lib/__tests__/merge-gate-ci.test.mjs and run it in the existing test gate, asserting the fully qualified mainRef passed through the production adapter.
6. `we:scripts/lib/merge-gate-ci.mjs:101` — Add a deterministic merge-gate regression test exercising the default carry implementation with a conflicting local origin/main ref and asserting the remote-tracking ref is used.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7785@c2954892e186d91bee3ace7b75dfd18411ab473c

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
