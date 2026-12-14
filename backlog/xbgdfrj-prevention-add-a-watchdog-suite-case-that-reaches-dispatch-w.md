---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Prevention — Add a watchdog-suite case that reaches dispatch with budgetLeft() exactly 0, for example a clock… (from web-everything/web-everything#7855 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/heavy-admission.mjs:1732` — Add a watchdog-suite case that reaches dispatch with budgetLeft() exactly 0, for example a clock that jumps past the budget during the pre-dispatch health recheck or marker write. Assert remoteExec is never called, the result is remote-budget-exhausted, and the marker is withdrawn. Longer term, a mutation-testing review lens could require every new budget guard to have a test that fails when that guard alone is deleted.
2. `we:scripts/readiness/heavy-admission.mjs:1753` — Export the defaults as named constants, or add one test that runs without the WE_HEAVY_REMOTE_WATCHDOG_* env vars. It should assert the watchdog log line appears only after the 60 s grace, and that a receipt arriving 30 s after the ended stop is still accepted inside the settle window. A cheap standards rule could also flag any env-overridable timing default that no test reads with the override absent.
3. `we:scripts/readiness/heavy-admission.mjs:1357` — Add a watchdog test that calls onRun with run A, then calls onRun with run B while a 'finished for A' probe is in flight, and asserts endedSignal stays unaborted and the timeout path still requires evidence for B. Durable class guard: a mutation-testing lane (e.g. Stryker scoped to readiness guard predicates) that flags surviving mutants on lines tagged `// Rule:`.
4. `we:scripts/readiness/heavy-admission.mjs` — Add a deterministic fake-timer regression test that replaces onRun identity during grace and during settle; require termination evidence to match the current dispatch generation before aborting or returning confirmed termination.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7855@181fa74730243370263bfc4abfd4cb73bd011906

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
