---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/plain-parts-harness-contract.md"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add a deterministic contract-coverage gate requiring every documented faulty sample to map to an… (from web-everything/web-everything#8137 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/plain-parts-harness-contract.md:169` — Add a deterministic contract-coverage gate requiring every documented faulty sample to map to an executable named test that asserts the specified observation failures.
2. `we:conformance-vectors/plain-parts-harness-contract.md:169` — Add a deterministic gate: a test that finds every `*-harness-contract.md` with a 'Faulty samples' table and requires a fixture that runs each line, with an explicit shrinking list of exceptions. Then add a disclosure fixture and a we:disclosure.vectors.test.ts in the shape of we:tabs.vectors.test.ts.
3. `we:conformance-vectors/plain-parts-harness-contract.md:169` — Add a deterministic test gate requiring every faulty-sample contract row to map to an executable sample and asserting its exact failing observations.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8137@0ce4d2e5e8f79d8b68312f561ee7c955fae70991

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
