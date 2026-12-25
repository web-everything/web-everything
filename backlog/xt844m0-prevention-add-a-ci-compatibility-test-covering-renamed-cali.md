---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/engine/reference-shape.mjs", "we:src/plateau/engine/engine.d.mts", "we:src/plateau/customer-zero.test.ts", "we:src/plateau/engine/account-state.test.ts", "we:src/plateau/engine/__tests__/reference-shape.test.mjs", "we:src/plateau/engine/__tests__/engine.d.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a CI compatibility test covering renamed calibration keys and asserting that legacy and canonical inp… (from plateauapp/plateau-app#316 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/engine/reference-shape.mjs:59` — Add a CI compatibility test covering renamed calibration keys and asserting that legacy and canonical inputs produce equivalent forecasts.
2. `we:src/plateau/engine/engine.d.mts:8` — Add a CI test replacing rampHalfLife with a distinct value, asserting omitted and explicit matching half-lives produce identical cumulative forecasts, and asserting the replacement changes the forecast.
3. `we:src/plateau/customer-zero.test.ts:33` — In we:src/plateau/customer-zero.test.ts, match bare ISO dates and month-day dates in comments of the engine files, match currency codes next to digits, and pin the reference account's host, seat and stage names to an allowlist, as EXAMPLE_PRICES already does for prices. Add the planted strings above as named negative cases.
4. `we:src/plateau/customer-zero.test.ts:173` — Move the saturation threshold into the reference platform figures, and add an AST check that lists every numeric literal in we:engine.mjs outside a short, explained allowlist (0, 1, unit conversions, solver tolerances).
5. `we:src/plateau/engine/account-state.test.ts:210` — Commit a comparison script that takes an engine file and a reference account by path, keeping the private account outside the repo, and require PR text that claims a count of equal results to name the script that produced it.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#316@24aba45ff4a49f46d15257a0fe7ac606d77ee6cc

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
