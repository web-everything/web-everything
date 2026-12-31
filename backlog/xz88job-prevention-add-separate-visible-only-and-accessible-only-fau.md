---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/input-family.fixture.ts", "we:conformance-vectors/input-family.vectors.ts", "we:conformance-vectors/__tests__/input-family.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add separate visible-only and accessible-only faulty samples and require the named silent-check c… (from web-everything/web-everything#8231 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/input-family.fixture.ts` — Add separate visible-only and accessible-only faulty samples and require the named silent-check cases to reject both in the existing faulty-sample gate.
2. `we:conformance-vectors/input-family.vectors.ts` — Give the long-word case a controlled folds setup and assert the resulting line count; add a clipping faulty sample that the existing faulty-sample gate must reject.
3. `we:conformance-vectors/input-family.vectors.ts:1405` — State once, in IN-2 to IN-4, that label, help and error are text, never HTML. Then add a test in we:input-family.vectors.test.ts that lists every `part` used in the suite and fails when one has no case with markup in label, help and error. Add `area-label-help-and-error-markup-stays-words` and the same for the text and number fields.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8231@29b23fe76c8c80b1e8e5d45596987ac85fdb53fa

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
