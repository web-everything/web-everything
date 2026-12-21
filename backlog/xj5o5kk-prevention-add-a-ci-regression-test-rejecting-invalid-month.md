---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/engine/forecast.ts", "we:src/plateau/engine/forecast.test.ts", "we:src/plateau/engine/engine.mjs", "we:src/plateau/engine/__tests__/forecast.test.mjs", "we:src/plateau/engine/__tests__/engine.test.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Prevention — Add a CI regression test rejecting invalid month/day combinations, including non-leap-year February 29, a… (from plateauapp/plateau-app#252 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/engine/forecast.ts:66` — Add a CI regression test rejecting invalid month/day combinations, including non-leap-year February 29, and validate that parsed calendar components match the input.
2. `we:src/plateau/engine/forecast.ts:137` — Validate supported provider identifiers at the API boundary and add a CI test asserting that unsupported identifiers produce an explicit error instead of a default forecast.
3. `we:src/plateau/engine/forecast.ts:159` — Add a deterministic boundary test asserting cumulative work at the returned day is at least the target and cumulative work on the preceding day is below it.
4. `we:src/plateau/engine/forecast.test.ts:25` — Add CI assertions for independently calculated historical bounds and for source tags on planDone and every milestone, alongside the existing figure checks.
5. `we:src/plateau/engine/engine.mjs:1` — Add CI tests named 'clamps multi-seat additions at maxCount', 'invalid quotas warn and use defaults or zero capacity', 'full daemon disk yields zero throughput', 'orphan AI stages yield zero throughput', and 'fixed provider overrun yields zero throughput', with explicit nondefault fixtures and assertions on each promised outcome.
6. `we:src/plateau/engine/engine.mjs` — Port named deterministic tests into plateauapp/plateau-app: 'invalid quotas use defaults and warn', 'seat increments clamp the result', 'full disk stops delivery', 'orphan stages stop delivery', 'fixed provider overrun stops delivery', and 'migration disables saved safety caps'; assert the corresponding capacities, warnings, counts, and migrated flags.
7. `we:src/plateau/engine/engine.mjs` — In we:src/plateau/engine/forecast.test.ts, add a direction test: for every host toggle, turning a general host off must not raise the forecast. Until the engine is fixed, either block toggling the daemon host in we:src/plateau/engine/forecast.ts, or mark the test as an expected failure pinned to the engine sha so the oddity cannot spread unnoticed.
8. `we:src/plateau/engine/forecast.test.ts` — Add a check:standards rule, or a vitest case, for vendored files: keep a manifest (path to sha256) and fail when the file's hash and the manifest disagree. Changing the manifest then becomes an explicit, reviewable act.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#252@3391d08b69ed3572fbf6abc3e9bd979e2265a624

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
