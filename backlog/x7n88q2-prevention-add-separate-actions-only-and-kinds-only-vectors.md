---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-plan.vectors.ts", "we:conformance-vectors/record-plan-harness-contract.md", "we:src/_includes/block-descriptions/record-plan.njk", "we:conformance-vectors/__tests__/record-plan.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add separate actions-only and kinds-only vectors and deterministic faulty samples that clear keyl… (from web-everything/web-everything#8280 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-plan.vectors.ts:383` — Add separate actions-only and kinds-only vectors and deterministic faulty samples that clear keyless expansion on each individual update.
2. `we:conformance-vectors/record-plan-harness-contract.md:45` — Require a harness-reader conformance case for each permitted shared-date format, asserting both normalized timestamps and rejecting a reader mutation that stops propagating the shared date.
3. `we:src/_includes/block-descriptions/record-plan.njk:34` — Add a case that sets `actions` and `labels` in one call and expects the step without a key to close, with a faulty sample "keeps a step without a key open when actions come with other lists". For the class: a mutation check over the changed conditions of the conformance fixtures that swaps `some` and `every` and requires a red test.
4. `we:conformance-vectors/record-plan-harness-contract.md:45` — Give the contract a small table of written forms and the moments they stand for (date once, year once, both in full), and have drivers run a shared moment reader against it.
5. `we:conformance-vectors/record-plan-harness-contract.md:45` — Add a deterministic harness normalization test comparing shared-date and repeated-date inputs and asserting both complete normalized moments.
6. `we:conformance-vectors/record-plan.vectors.ts:383` — Add separate named vectors for each update and fault samples that clear expansion on each individual update; enforce their detection through the existing conformance test mechanism.
7. `we:conformance-vectors/record-plan.vectors.ts:634` — Add a named legend-stability transition vector and a fault sample that adds a legend entry upon opening, with detection enforced by the conformance suite.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8280@4afcb5b1c6c82bdd2b46144006f9afa888e50705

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
