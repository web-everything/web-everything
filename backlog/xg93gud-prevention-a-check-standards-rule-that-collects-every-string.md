---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/await-verify-pass.mjs", "we:scripts/verify-lane.mjs", "we:scripts/conveyor/__tests__/verify-gate-job.test.mjs", "we:scripts/conveyor/__tests__/verify-dispatch.test.mjs", "we:scripts/conveyor/verify-dispatch.mjs", "we:scripts/conveyor/__tests__/await-verify-pass.test.mjs", "we:scripts/__tests__/verify-lane.test.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# Prevention — A check:standards rule that collects every string literal compared against infrastructure.reason… (from web-everything/web-everything#7771 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/await-verify-pass.mjs:486` — A check:standards rule that collects every string literal compared against infrastructure.reason and fails when a reason produced by verificationInfrastructureFailure is missing from any allowlist. An alternative is to export one KILL_REASONS constant from we:lane-verify.mjs and require consumers to import it.
2. `we:scripts/verify-lane.mjs:1140` — Add a per-call watchdog fixture case in we:verify-lane-local.test.mjs for a mainVitest remote red followed by a confirm, asserting the confirm's timeout.ms and FAST_RUN_TIMEOUT_ENV. More generally, derive the timeout once per logical phase rather than per runGate call site.
3. `we:scripts/conveyor/__tests__/verify-gate-job.test.mjs:72` — Write guard tests as a pair: the same fixture with the guarded field removed must take the opposite path. A review lens could require this control case for every 'refuses X' test.
4. `we:scripts/conveyor/__tests__/verify-dispatch.test.mjs:250` — Add a lint rule that flags calls passing more arguments than a locally imported function declares (for example, eslint with type-aware checking, or a TypeScript JSDoc check over scripts/).
5. `we:scripts/conveyor/verify-dispatch.mjs:565` — Add a deterministic boundary test covering oversized lines across chunks and budget-shaped suffixes; verify it fails when the oversized-line guard is removed.
6. `we:scripts/verify-lane.mjs:781` — Add a deterministic regression test that changes the settings fixture during the injected count operation and asserts that the announced floor and subsequent phase watchdog timeout remain identical.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7771@f78b65dc3bd17574939578c972ffc0d8100d5a97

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
