---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/press-area.fixture.ts", "we:conformance-vectors/press-area.vectors.ts", "we:conformance-vectors/__tests__/press-area.vectors.test.ts", "we:conformance-vectors/__tests__/press-area.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a parameterized attribute-removal test covering size and row, asserting their documented defa… (from web-everything/web-everything#8229 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/press-area.fixture.ts` — Add a parameterized attribute-removal test covering size and row, asserting their documented default behavior after an explicit value is removed.
2. `we:conformance-vectors/press-area.vectors.ts` — Require an intermediate outcome assertion between guarded and recovery presses, and add a faulty sample that activates on the guarded press while suppressing recovery.
3. `we:conformance-vectors/press-area.vectors.ts:528` — Add cases for a disabled field and for a disabled button in its own press area, each with a faulty sample ('looks only for ordinary turned-off buttons'). As a gate, have the suite test require that each `kind` that can be disabled appears with `disabled: true` in at least one PA-9 case.
4. `we:conformance-vectors/press-area.vectors.ts:543` — Add a case `a-badge-in-the-flow-beside-a-small-link` with its own faulty sample. As a gate, have the suite test require every `position` value to appear in PA-9 both with and without a row.
5. `we:conformance-vectors/__tests__/press-area.vectors.test.ts:53` — Keep named witness cases for each fault and deterministically require those cases to reject it; generate any exhaustive failure inventory rather than requiring manual synchronization.
6. `we:conformance-vectors/press-area.vectors.ts` — Add an explicit guarantee-to-case-and-observation mapping and a deterministic gate requiring each mapped assertion to have a corresponding failing faulty sample.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8229@12fe61872583d03013425a5d2ca36b3e5c64c549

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
