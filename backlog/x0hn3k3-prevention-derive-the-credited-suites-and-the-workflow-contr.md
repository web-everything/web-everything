---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Derive the credited suites and the workflow contracts from one table, so a suite without a contra… (from web-everything/web-everything#8047 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/shard-assign.test.mjs:617` — Derive the credited suites and the workflow contracts from one table, so a suite without a contract row receives no credit. Otherwise, assert the literal list of seven workflow:job:step keys in a named test.
2. `we:scripts/ci/__tests__/shard-assign.test.mjs:317` — In ciWorkflowProblems, refuse a truthy continue-on-error on the job or step for every we:ci.yml suite (the live suite is deliberately non-blocking), and refuse `|| true` or `|| :` on the test_args line. Add both to the existing mutation table.
3. `we:scripts/ci/__tests__/shard-assign.test.mjs:199` — Add an acceptance line to #8760: the merge scan holds any PR that adds or changes a NOT_RUN entry, with a named test in we:scripts/__tests__/pr-merge-gate.test.mjs.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8047@0b16a251e99b9df29e7486501310ed63374ccbea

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
