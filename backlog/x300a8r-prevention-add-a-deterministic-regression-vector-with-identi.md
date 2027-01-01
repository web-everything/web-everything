---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/record-plan.fixture.ts", "we:conformance-vectors/record-plan.vectors.ts", "we:conformance-vectors/record-plan-harness-contract.md", "we:conformance-vectors/__tests__/record-plan.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic regression vector with identical labels and distinct kind identifiers, includ… (from web-everything/web-everything#8275 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/record-plan.fixture.ts` — Add a deterministic regression vector with identical labels and distinct kind identifiers, including work and waiting, and a fault sample that merges by label.
2. `we:conformance-vectors/__tests__/record-plan.fixture.ts` — Require finite parse results and add table-driven invalid timestamp vectors asserting unreadable text, no invalid bar, and continued availability of unrelated rows.
3. `we:conformance-vectors/__tests__/record-plan.fixture.ts` — Add a deterministic nullable-input vector and a type-aware boundary coverage check for advertised nullable collection entries.
4. `we:conformance-vectors/record-plan.vectors.ts` — Add fault-backed vectors for duplicate keys, invalid keys, keyless link/name fallback, and disappearing controls; require each RV-16 identity branch to map to an assertion.
5. `we:conformance-vectors/record-plan-harness-contract.md` — Add a planned-end observation and omission fault, and maintain a checked mapping from each milestone guarantee to its named vector and assertion.
6. `we:conformance-vectors/record-plan.vectors.ts` — Add a zero-measure vector and a fault that suppresses unknown pieces when no numeric duration exists.
7. `we:conformance-vectors/record-plan-harness-contract.md` — Introduce a checked guarantee-to-test manifest containing the named case and observable assertion for each requirement, with fault samples for deterministic behaviors.
8. `we:conformance-vectors/record-plan.vectors.ts:775` — Add a hidden label with an early start and with a dropped need, asserting `nowhere`, plus one faulty sample for each. As a gate: for each observe key that returns step names, require at least one case whose named step is hidden.
9. `we:conformance-vectors/record-plan.vectors.ts:234` — Add a case with a hidden inner step of tone `error` that expects `needLook: [0]`, with a faulty sample 'counts the tone of a hidden step'. As a gate: every faulty sample about a hidden value must have a line for each observe key derived from that value.
10. `we:conformance-vectors/record-plan.vectors.ts:953` — Add `mailto:` and `data:` entries to reading/refused-addresses. As a gate: share one list of refused addresses across the record suites and check that every suite citing RV-8 uses it.
11. `we:conformance-vectors/record-plan.vectors.ts:975` — Extend reading/a-key-is-never-shown with an outer and an inner step with distinctive keys, both open and closed, asserting `nowhere`, plus a faulty sample 'writes the key on the button'.
12. `we:conformance-vectors/record-plan.vectors.ts` — Add a deterministic parameterized coverage gate for all four bound-presence combinations.
13. `we:conformance-vectors/record-plan-harness-contract.md` — Add a named driver-contract test proving that an open step with individual actions and supplementary sums receives the intended verdict.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8275@146e8ee95f48319a4845b1a500385046758be5bf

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
