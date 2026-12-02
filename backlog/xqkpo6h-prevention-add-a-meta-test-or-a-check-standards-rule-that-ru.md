---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/__tests__/heavy-admission.test.mjs", "we:scripts/readiness/__tests__/heavy-admission-run-ceiling.test.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Add a meta-test (or a check:standards rule) that runs the negative modes in a child vitest proces… (from web-everything/web-everything#7751 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/__tests__/heavy-admission.test.mjs:115` — Add a meta-test (or a `check:standards` rule) that runs the negative modes in a child vitest process and asserts a non-zero exit with the expected message. Require every `skipIf(env)` negative-run test to be paired with a default-run harness that invokes it.
2. `we:scripts/readiness/__tests__/heavy-admission.test.mjs:45` — Consolidate the guard into a registration helper and add a deterministic check preventing these suites from defining additional host-probe patching implementations.
3. `we:scripts/readiness/__tests__/heavy-admission-run-ceiling.test.mjs:32` — Add a shared parameterized control suite that runs against each installed guard and asserts rejection plus recorded violations for every inventory entry.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7751@97f3fd4c215017eae8af744e7fb7fe765b895f64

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
