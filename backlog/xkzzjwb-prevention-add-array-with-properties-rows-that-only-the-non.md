---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:docs/agent/testing.md", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add array-with-properties rows that only the non-array guard can refuse. For example, use Object.… (from web-everything/web-everything#7722 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:191` — Add array-with-properties rows that only the non-array guard can refuse. For example, use `Object.assign([], repair.rulingNotAddressed)` for rna, `[Object.assign([], {finding:{key:'k'}})]` for matches, `[{finding:Object.assign([], {key:'k'})}]` for finding, and `Object.assign([], {id:'x'})` for rung. More generally, add a mutation-testing gate (e.g. Stryker scoped to pendingExemptRoute) that fails on surviving mutants in gate-policy predicates.
2. `we:docs/agent/testing.md:741` — Add a parameterised test over every pending-exempt route fixture (E1-E7). Each case adds `fix-hold`, or makes the kill-sentinel stat succeed, and asserts that `readLivePushHold` returns that hold. Add a standards check that `pendingExemptRoute` is imported only by `we:scripts/conveyor/reconcile-fix-dispatch.mjs`.
3. `we:docs/agent/testing.md:743` — Add the two named cases to the required test suite, asserting that each hold prevents dispatch and both resume paths.
4. `we:docs/agent/testing.md:744` — Add parameterized E7 integration cases for both independent stops and require them in the test gate.
5. `we:docs/agent/testing.md:740` — Add a named boundary regression test asserting pending remains present and both downstream gates still refuse clearance, and run it in the test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7722@1243613b4a600d49c9b7d33b69b955b94e0666d1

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
