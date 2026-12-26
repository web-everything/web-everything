---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/codex-usage-ledger.test.mjs", "we:scripts/lib/codex-usage-ledger.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add deterministic reader regression tests comparing observable results across old, new, and mixed… (from web-everything/web-everything#8088 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/codex-usage-ledger.test.mjs:130` — Add deterministic reader regression tests comparing observable results across old, new, and mixed rows, and include them in the normal test gate.
2. `we:scripts/lib/__tests__/codex-usage-ledger.test.mjs:133` — Add a deterministic multi-event regression test covering both valid and invalid first IDs to the existing ledger test suite.
3. `we:scripts/lib/codex-usage-ledger.mjs:138` — Add cases to the existing it.each: a valid uuid with a prefix, a valid uuid with a suffix, a job name over 100 characters and a step over 80 characters. For the class, file a check:standards rule that an anchored allow-list pattern guarding persisted values needs a test with a valid value plus extra text.
4. `we:scripts/lib/__tests__/codex-usage-ledger.test.mjs:130` — Add deterministic, parameterized reader-equivalence tests comparing observable results across old, new, and mixed rows.
5. `we:scripts/lib/__tests__/codex-usage-ledger.test.mjs:130` — Add CI-run parameterized compatibility tests for each reader, asserting identical outputs across old, new, and mixed ledger fixtures.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8088@b5c337ccd9601ac29d8624c1483745444fb3c122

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
