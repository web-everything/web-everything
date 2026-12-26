---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — A lint rule for tests: a vi.mock factory for a node: builtin that claims pass-through must use vi… (from web-everything/web-everything#8096 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/shard-assign.test.mjs:14` — A lint rule for tests: a vi.mock factory for a node: builtin that claims pass-through must use vi.fn(original), and the test must assert the outcome of the recorded call, for example mock.results[0].type is 'return' together with getMockImplementation() being the real function.
2. `we:scripts/ci/__tests__/shard-assign.test.mjs:894` — Extend the refusal test ('reads no content of an oversized list, and never more than the limit') and add a throwing-read case, each asserting exactly one recorded close; as a general guard, run mutation testing on readBounded that moves cleanup out of finally.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8096@fdbe3d2bf9315fb0a7c6c4fcc9a9594a1d77af7b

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
