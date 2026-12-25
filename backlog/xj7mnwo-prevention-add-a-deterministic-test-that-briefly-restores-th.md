---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/query-refresh.fixture.ts", "we:conformance-vectors/query-refresh-harness-contract.md"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic test that briefly restores the hidden value through the page-state model and… (from web-everything/web-everything#7996 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/query-refresh.fixture.ts:222` — Add a deterministic test that briefly restores the hidden value through the page-state model and requires the watcher alone to record it.
2. `we:conformance-vectors/query-refresh-harness-contract.md:16` — Gate the suite with a delayed-start sample that completes within handWithin and must fail a separate immediate-send assertion.
3. `we:conformance-vectors/query-refresh-harness-contract.md:30` — Add a deterministic boundary test covering five seconds and an over-budget filter, asserting the latter's grading status explicitly.
4. `we:conformance-vectors/__tests__/query-refresh.fixture.ts:167` — Add a rows-only flash fault (amount stays null) to both stays-away cases. For the class, add a mutation gate over the fixture's observation helpers (`look`, `hidden`, the `observed` map) that fails when a disabled branch leaves the suite green.
5. `we:conformance-vectors/__tests__/query-refresh.fixture.ts:307` — Add a test beside the existing `saidWithin` one that runs both `wait-for-filter` cases with `filterAfter: filterWithin + 2` and expects them not to pass. For the class, add a meta-test that requires every driver-declared time to have an over-the-limit sample.
6. `we:conformance-vectors/query-refresh-harness-contract.md:16` — Add a deterministic test in we:conformance-vectors/__tests__/query-refresh.vectors.test.ts that separately asserts immediate request initiation and rejects a sample that starts late but completes within handWithin.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7996@629604bdc8d65b29900a2ab559643c5a28505fbe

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
