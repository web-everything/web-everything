---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/workflow-contract.mjs", "we:scripts/__tests__/ci-workflow.test.ts", "we:scripts/ci/__tests__/workflow-contract.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Extend the deterministic workflow contract to require unconditional checkout execution and add the named… (from frontier-ui/frontierui#214 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/workflow-contract.mjs:147` — Extend the deterministic workflow contract to require unconditional checkout execution and add the named negative test, including mutation verification of that guard.
2. `we:scripts/ci/workflow-contract.mjs:147` — Compare the whole first step, `same(sorted(steps[0]), { uses: 'actions/checkout@v4', with: { 'sparse-checkout': 'scripts/ci' } })`, and add cases to 'only its own script may say that the tests can be skipped' that set `env.NODE_OPTIONS`, another `uses` ref and `if` on steps[0]. This makes it a deterministic `check:standards` gate.
3. `we:scripts/__tests__/ci-workflow.test.ts:106` — Extend the named checkout contract test to reject a false checkout condition, and enforce the complete expected checkout step or explicitly validate its execution controls.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#214@06bdfea37e8e1c9aa14b9f926a947eafcd61daf2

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
