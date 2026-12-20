---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/engine/forecast.ts", "we:src/plateau/engine/engine.mjs", "we:src/plateau/engine/forecast.test.ts", "we:src/plateau/engine/__tests__/forecast.test.mjs", "we:src/plateau/engine/__tests__/engine.test.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Prevention — Add a deterministic threshold-boundary test asserting that the returned day's cumulative work reaches the… (from plateauapp/plateau-app#252 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/engine/forecast.ts:161` — Add a deterministic threshold-boundary test asserting that the returned day's cumulative work reaches the target and the preceding day's does not.
2. `we:src/plateau/engine/forecast.ts:138` — Gate changes with a deterministic all-hosts-off test asserting zero modelled and cumulative delivery and null completion dates for unfinished work.
3. `we:src/plateau/engine/forecast.ts:66` — Add parameterized validation tests for invalid month/day combinations and valid leap days, requiring exact calendar round-trip validation.
4. `we:src/plateau/engine/forecast.ts:139` — Add a deterministic loader-to-forecast contract test requiring unsupported provider IDs to produce a readable error.
5. `we:src/plateau/engine/forecast.ts:167` — Add an independently calculated fixture asserting both spread factors and resulting endpoint dates, including a slow endpoint beyond the forecast window.
6. `we:src/plateau/engine/engine.mjs` — Port the corresponding engine regression tests into this repository's test gate and require named boundary assertions for each retained guard guarantee.
7. `we:src/plateau/engine/forecast.test.ts:6` — Add a deterministic unit test using project values distinct from the sample and engine defaults, asserting the complete Inputs object.
8. `we:src/plateau/engine/forecast.test.ts:10` — Add deterministic fixtures with known cumulative crossings and weekly averages, asserting exact central and range dates, including completed work and window boundaries.
9. `we:src/plateau/engine/forecast.ts:159` — Add a deterministic threshold test asserting cumulative work at the returned day reaches the target and cumulative work on the previous day does not, including a small positive remainder.
10. `we:src/plateau/engine/forecast.ts:65` — Require a calendar round-trip match and add table-driven tests for invalid days, months, and non-leap-year February 29.
11. `we:src/plateau/engine/forecast.ts:137` — Validate supported seat-plan identifiers and add a deterministic rejection test for unknown identifiers.
12. `we:src/plateau/engine/engine.mjs:313` — Port named regression tests for invalid quotas, zero disk capacity, orphan stages, fixed-use overruns, oversized seat additions, and legacy safety-cap migration into the repository's test gate.
13. `we:src/plateau/engine/engine.mjs:1` — Add a deterministic check:standards rule (or a vitest case) that hashes we:src/plateau/engine/engine.mjs against a recorded sha256 next to it, plus the source engine's hash when it is available. Any edit then fails until the recorded hash is deliberately updated.
14. `we:src/plateau/engine/forecast.test.ts` — For each input named in the description, add a review lens or test template that asserts a signed change in the forecast date or throughput between two explicit settings, and the null date for a step past the window. It should be named one test per guarantee in we:src/plateau/engine/forecast.test.ts.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#252@484b4287583829ca3ceb016f5446890f4c5931e5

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
