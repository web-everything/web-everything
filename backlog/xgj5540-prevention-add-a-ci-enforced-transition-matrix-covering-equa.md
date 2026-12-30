---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/data-state.fixture.ts", "we:conformance-vectors/data-state.vectors.ts", "we:conformance-vectors/__tests__/data-state.vectors.test.ts", "we:conformance-vectors/__tests__/data-state.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a CI-enforced transition matrix covering equal, missing, invalid, and unchanged counts betwee… (from web-everything/web-everything#8227 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/data-state.fixture.ts` — Add a CI-enforced transition matrix covering equal, missing, invalid, and unchanged counts between contradictions.
2. `we:conformance-vectors/__tests__/data-state.fixture.ts` — Gate the fixture with parameterized invalid-zoned-moment cases for as-of, heard-at, and from, asserting their documented fallback behavior.
3. `we:conformance-vectors/data-state.vectors.ts` — Require below/equal/above threshold vectors in CI and include a strict-comparison faulty sample.
4. `we:conformance-vectors/data-state.vectors.ts` — Add an attribute observation key and a CI-tested faulty sample that updates rendering correctly while omitting reflection.
5. `we:conformance-vectors/data-state.vectors.ts` — Add locale-distinguishing count vectors and an English-only numeric formatter faulty sample to the existing CI matrix.
6. `we:conformance-vectors/data-state.vectors.ts:167` — Add cases with whole and fewer used, with `short` and with `for`, plus one faulty sample each. As a class guard, add a deterministic check in the suite test: each state-changing rule must have a case that observes `seen`, `told`, `described` and the short form, or must list the missing one under 'Not graded'.
7. `we:conformance-vectors/data-state.vectors.ts:618` — Add `told` to this case, plus a faulty sample 'tells the counts of withheld data'. As a class guard, add a deterministic check in the suite test: a case that asserts something is absent from `seen` must also observe `told`.
8. `we:conformance-vectors/__tests__/data-state.vectors.test.ts:49` — Use a small explicit witness mapping with a deterministic test requiring each fault to fail its named witness; generate exhaustive fault-impact tables rather than maintaining them manually.
9. `we:conformance-vectors/__tests__/data-state.fixture.ts` — Add a parameterized transition test covering missing, invalid, and changed-state intermediates and asserting that only count agreement rearms the warning.
10. `we:conformance-vectors/__tests__/data-state.fixture.ts` — Add deterministic invalid-zoned timestamp vectors for as-of, heard-at, and from, checking their documented fallback behavior and absence of exceptions.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8227@fc085320b3fb333dbdb36853fd2e3fc01ba43214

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
