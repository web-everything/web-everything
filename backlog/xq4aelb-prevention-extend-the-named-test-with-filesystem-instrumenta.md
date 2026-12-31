---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/pnpm-setup.test.mjs", "we:scripts/live-keep.harness.mjs", "we:scripts/__tests__/live-keep.harness.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Extend the named test with filesystem instrumentation that asserts zero read attempts or bytes read from… (from plateauapp/plateau-app#406 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/pnpm-setup.test.mjs:202` — Extend the named test with filesystem instrumentation that asserts zero read attempts or bytes read from each rejected file, and run it in CI.
2. `we:scripts/live-keep.harness.mjs:22` — Add a CI test that changes existing and absent keys and the alarm, throws, and asserts that all original state is restored.
3. `we:scripts/pnpm-setup.test.mjs:202` — Extend the named parameterized test with filesystem-read instrumentation that deterministically asserts zero reads of each rejected file.
4. `we:scripts/pnpm-setup.test.mjs` — Instrument filesystem reads in the subprocess test and assert zero reads of each rejected file; require this named test to fail when the read is moved before validation.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#406@e8b0038ad11661367264192a1185542c720623a7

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
