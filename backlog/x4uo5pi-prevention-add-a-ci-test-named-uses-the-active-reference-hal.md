---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/engine/engine.d.mts", "we:src/plateau/customer-zero.test.ts", "we:src/plateau/engine/engine.mjs", "we:src/plateau/engine/account-state.test.ts", "we:src/plateau/engine/__tests__/engine.d.test.mjs", "we:src/plateau/engine/__tests__/engine.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a CI test named 'uses the active reference half-life when omitted' in we:plateauapp/plateau-app/src/p… (from plateauapp/plateau-app#316 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/engine/engine.d.mts:8` — Add a CI test named 'uses the active reference half-life when omitted' in we:plateauapp/plateau-app/src/plateau/engine/account-state.test.ts: replace rampHalfLife, omit plan.halfLife, and assert the expected waste at a fixed elapsed time; also assert an explicit halfLife overrides the reference.
2. `we:src/plateau/customer-zero.test.ts:142` — Pin the whole example file in the test, by a digest or a full snapshot of its numeric leaves, so any changed figure must be approved deliberately. This is a deterministic gate that extends EXAMPLE_PRICES to every number.
3. `we:src/plateau/engine/engine.mjs:261` — Extend the AST scan to list every numeric literal in we:src/plateau/engine/engine.mjs against an allowlist with a reason for each, and move the saturation threshold into the reference account's platform figures.
4. `we:src/plateau/engine/account-state.test.ts:218` — Compare the base engine with the new one on an invented account mapped to both shapes, and commit the base engine's outputs as the expected values. A PR check could also require each Acceptance guarantee to name its test.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#316@88d65d199e89a02d622500abf6c218f4c7bd47da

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
