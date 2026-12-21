---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/engine/forecast.ts", "we:src/plateau/engine/engine.mjs", "we:src/plateau/engine/forecast.test.ts", "we:src/plateau/engine/__tests__/forecast.test.mjs", "we:src/plateau/engine/__tests__/engine.test.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Prevention — Add a deterministic boundary test asserting that cumulative work on the returned day reaches the target a… (from plateauapp/plateau-app#252 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/engine/forecast.ts` — Add a deterministic boundary test asserting that cumulative work on the returned day reaches the target and cumulative work on the preceding day does not.
2. `we:src/plateau/engine/forecast.ts` — Add parameterized calendar-validation tests covering invalid days and months, valid leap days, and date round-trip equality.
3. `we:src/plateau/engine/forecast.ts` — Add parameterized adapter tests for initially disabled providers at counts below, equal to, and above their preset counts, asserting both activation and effective capacity.
4. `we:src/plateau/engine/engine.mjs` — Add named regression cases in we:plateauapp/plateau-app/src/plateau/engine/forecast.test.ts or a dedicated engine test file, and gate these guards with targeted mutation tests, including explicit values that differ from defaults.
5. `we:src/plateau/engine/forecast.ts:142` — Add a parameterized adapter test covering initially disabled providers at counts below, equal to, and above their preset count, asserting effective activation and capacity.
6. `we:src/plateau/engine/forecast.test.ts` — Use fresh inputs that have never been computed (e.g. a new seat count) in the timing test, or load the engine module fresh, so the cache is cold. Add a review rule: timing tests on cached code must state whether they measure the cold or the warm path.
7. `we:src/plateau/engine/forecast.test.ts` — Sensitivity tests should assert a minimum effect size on what the user sees (e.g. throughput changes by at least 0.1 a day, or the plan-done date moves by at least a day), not just inequality. Add a review rule for sensitivity tests.
8. `we:src/plateau/engine/forecast.ts` — Map each promise in the slice card's Acceptance to a named test case, and check the mapping with a card-to-test lint. In particular, add a test with a step too large to finish within 365 days that asserts date === null, and one that asserts lo < tot < hi on the sample.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#252@a0ff18faa942bb075234941a03c0247741d22ca5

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
