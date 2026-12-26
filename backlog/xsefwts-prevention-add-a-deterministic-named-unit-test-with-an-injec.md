---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/shard-assign.mjs", "we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic named unit test with an injected reader spy and allowed returning false; asse… (from web-everything/web-everything#8091 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/shard-assign.mjs:53` — Add a deterministic named unit test with an injected reader spy and `allowed` returning false; assert an undefined result and zero reader calls.
2. `we:scripts/ci/shard-assign.mjs:53` — Add a named test that calls readBounded with a counting `read` and `allowed = () => false`, and expects undefined and zero read calls. Optionally pass the fstat result to `allowed` and compare dev/ino with the file at the real path. For the class: a mutation step in CI over changed guard conditions, which fails when no test reddens.
3. `we:scripts/ci/shard-assign.mjs:60` — Add the named reader-spy test to the automated suite, explicitly passing a false-returning predicate rather than relying on its permissive default.
4. `we:scripts/ci/shard-assign.mjs` — Add a deterministic unit test supplying a rejecting allowed callback and a spy reader, asserting undefined and zero reader calls.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8091@6579e50df6b6d8f3cb35c8a38067cef01af72427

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
