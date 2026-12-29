---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/probation-build-run.mjs", "we:scripts/operations/worker-wrapper.mjs", "we:scripts/lib/codex-model-routing.mjs", "we:scripts/operations/__tests__/probation-build-run.test.mjs", "we:scripts/operations/__tests__/worker-wrapper.test.mjs", "we:scripts/lib/__tests__/codex-model-routing.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic integration test that supplies 20 distinct caller names through realIo and as… (from web-everything/web-everything#8166 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/probation-build-run.mjs:905` — Add a deterministic integration test that supplies 20 distinct caller names through realIo and asserts successful filtering with all caller names and hold identity retained.
2. `we:scripts/operations/worker-wrapper.mjs:619` — Add a deterministic detached-launch test with valid exec arguments and a forbidden environment name, asserting rejection, no spawn, and no specification directory.
3. `we:scripts/lib/codex-model-routing.mjs:65` — Add a check:standards rule or source-scan test that lists the environment names read by refusing guards (isUnderTest, guardedPoolRoot, the auth policy, supervision) and requires each to be on CODEX_START_ENV_ALLOWLIST or on a written list of deliberate omissions such as CI and LANE_SESSION.
4. `we:scripts/operations/worker-wrapper.mjs:339` — Add a refused WE_CODEX_PASS_ENV row to the existing 'refused, nothing started and nothing written' table, which already asserts the result file, the record, the spec folder and launchDetached. As the durable guard, file a review-checklist or gate item that each refusal named in a comment has a test case for every entry point it names.
5. `we:scripts/operations/worker-wrapper.mjs:619` — Add a parameterized regression test covering both refusal conditions at both entry points, asserting that rejection precedes filesystem changes and spawning.
6. `we:scripts/operations/probation-build-run.mjs:906` — Add a deterministic boundary test for 20 caller names plus required identity variables, and pass internal names separately from the caller allowance.
7. `we:scripts/operations/worker-wrapper.mjs:337` — Gate both launch paths with a named regression test asserting unchanged existing result files and absent completion records and spec directories after forbidden-name rejection.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8166@286ac7227eb39e111e5cdd12aa16e7e9dab9010b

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
