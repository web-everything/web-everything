---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/__tests__/heavy-admission-remote-watchdog.test.mjs", "we:scripts/readiness/remote-exec.mjs", "we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/__tests__/remote-exec.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Prevention — Run the prep's mutant table (Mn → named test) as a scripted mutation gate in the build lane, so a… (from web-everything/web-everything#7855 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/__tests__/heavy-admission-remote-watchdog.test.mjs:72` — Run the prep's mutant table (Mn → named test) as a scripted mutation gate in the build lane, so a mutant that survives fails the build. W8 should also assert, after waiting past grace + settle, that endedSignal stays un-aborted and the watchdog log line never appears.
2. `we:scripts/readiness/__tests__/heavy-admission-remote-watchdog.test.mjs:51` — Give each freshness predicate its own scenario that breaks only that predicate: a sample after identification that is 31s old, served through the cache, and a sample before identification inside the age window, served with the cache empty. Enforce this with the same scripted mutant-table gate.
3. `we:scripts/readiness/remote-exec.mjs:1727` — Run the scripted mutation gate over every new guard line in the diff, not just the prep's listed mutants. Also add three tests: a delta retry after endedSignal aborts, a health read that hangs only after the slot wait has begun, and the budget expiring between the marker write and the timer being armed.
4. `we:scripts/readiness/heavy-admission.mjs:1703` — Add a watchdog case where finishedEvidence names run A while executionRun is run B, and assert exit 124 with the marker kept. More broadly, add a review-lens rule that every equality guard which releases quarantine needs a negative test with a mismatched value.
5. `we:scripts/readiness/__tests__/heavy-admission-remote-watchdog.test.mjs:56` — Make the before-identification case stub peekTelemetry to return null or a stale sample, so that only the time gate decides the outcome. More broadly, add a review-lens rule: for each guard-named test, show a mutation of that guard reddening that specific test.
6. `we:scripts/readiness/__tests__/heavy-admission-remote-watchdog.test.mjs:91` — Add a deterministic, parameterized integration test through main that captures the remote timeout for each command kind under a smaller verify caller budget.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7855@5451df181467fb069beeddf1a281fb22e44a053f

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
