---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:docs/agent/testing/review-loop-error-classes.md"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Require behavioral contract clauses to reference named tests, validate those references with a de… (from web-everything/web-everything#7749 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:docs/agent/testing/review-loop-error-classes.md:33` — Require behavioral contract clauses to reference named tests, validate those references with a deterministic documentation check, and parameterize the publication-head test over mismatched, missing, and throwing reads.
2. `we:docs/agent/testing/review-loop-error-classes.md:33` — Add parameterized regression tests for missing and throwing live-head reads, asserting the named refusal and no publication writes, and run them in the automated test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7749@e7e86e3712ef906c3d743b8ab0fc85288510f6ab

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
