---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/remote-exec.mjs", "we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/__tests__/remote-exec.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Prevention — Latch streamEnded when the run ssh returns (endedSignal.aborted at that moment), not at receipt t… (from web-everything/web-everything#7855 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/remote-exec.mjs:1833` — Latch `streamEnded` when the `run` ssh returns (endedSignal.aborted at that moment), not at receipt time. Add an E-test that aborts endedSignal inside `finish` after a normal run close and asserts a standards code 0 stays mode:'remote'. A review lens should ask, for every new cross-phase signal, which phase it can land in.
2. `we:scripts/readiness/heavy-admission.mjs:1281` — Add a review lens: when a Rule or doc comment describes an outcome, check it against the defending test's expected result (W2 here).

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7855@2b1d3f3f5bd7b18c1c3dc870cf11ae52fb1c7252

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
