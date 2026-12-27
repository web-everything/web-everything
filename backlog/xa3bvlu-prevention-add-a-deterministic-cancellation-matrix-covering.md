---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/tabs.fixture.ts", "we:conformance-vectors/tabs.vectors.ts", "we:conformance-vectors/record-table.vectors.ts", "we:conformance-vectors/code-view.vectors.ts", "we:src/_includes/block-descriptions/tabs.njk", "we:src/_includes/block-descriptions/code-view.njk", "we:src/_data/blocks/tabs.json", "we:conformance-vectors/record-lanes.vectors.ts", "we:conformance-vectors/__tests__/record-lanes.vectors.test.ts", "we:conformance-vectors/__tests__/tabs.vectors.test.mjs", "we:conformance-vectors/__tests__/record-table.vectors.test.mjs", "we:conformance-vectors/__tests__/code-view.vectors.test.mjs", "we:conformance-vectors/__tests__/record-lanes.vectors.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic cancellation matrix covering pointer, arrow, Enter and Space activation in bo… (from web-everything/web-everything#8120 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/tabs.fixture.ts:120` — Add a deterministic cancellation matrix covering pointer, arrow, Enter and Space activation in both activation modes.
2. `we:conformance-vectors/__tests__/tabs.fixture.ts:140` — Gate every activation path with parameterized cases for both native disabled and aria-disabled tabs.
3. `we:conformance-vectors/tabs.vectors.ts` — Add a deterministic configuration matrix separating omitted, explicit valid and unknown attribute values.
4. `we:conformance-vectors/record-table.vectors.ts` — Require timestamp cases with a valid requested zone distinct from both UTC and the reader's zone.
5. `we:conformance-vectors/code-view.vectors.ts` — Add deterministic peer-preservation assertions and fault samples for partial recolouring and source changes across add, change and remove operations.
6. `we:src/_includes/block-descriptions/tabs.njk:26` — Add a deterministic identity-and-state preservation case with a faulty sample that rebuilds nodes while restoring the input value.
7. `we:src/_includes/block-descriptions/code-view.njk:26` — Add a deterministic browser contrast measurement for both themes and a low-contrast faulty sample.
8. `we:src/_data/blocks/tabs.json` — Add persistence cases and a deterministic contract-to-case mapping gate for newly published behavioral attributes.
9. `we:conformance-vectors/record-lanes.vectors.ts:75` — Add a lanes case that mirrors `hidden/hidden-is-not-called-unreadable` with `[{ hidden: true }, [unknown, hidden]\]`. Add a check that every record-* suite taking `absences` has a case for each of the three hidden forms (`reason`, `hidden: true`, list item).
10. `we:conformance-vectors/record-table.vectors.ts:70` — Extend `hidden/a-value-beside-a-hidden-entry-is-nowhere` with `tones` and `trends`, expecting `cellTones` null and `strokes` empty. Add matching faulty samples, 'keeps the tone of a hidden value' and 'draws the trend of a hidden value', which the existing sample-to-case test then enforces.
11. `we:conformance-vectors/record-lanes.vectors.ts:191` — Move the Record Table list of bad addresses (disguised script, mailto, script, user name) into a shared constant that every record-* suite with a `links` input must use, with a test that each such suite includes it.
12. `we:conformance-vectors/record-table.vectors.ts:130` — State in RV-7 that the origin shown is that of the resolved `href` (or that a mismatch is refused). Add a case with a mismatched object and a faulty sample 'shows the origin the object claims'.
13. `we:conformance-vectors/__tests__/record-lanes.vectors.test.ts:45` — Validate that each sample fails its documented cases and keys without requiring unrelated cases to pass; add a deterministic meta-test showing that another case exposing the same fault does not invalidate sample validation.
14. `we:conformance-vectors/tabs.vectors.ts` — Add a deterministic suite check requiring separate omitted-value and explicit-default cases for enumerated settings with documented defaults.
15. `we:conformance-vectors/__tests__/tabs.fixture.ts` — Parameterize cancellation conformance tests across pointer, Enter, Space, and arrow activation, with mode-specific focus assertions.
16. `we:conformance-vectors/code-view.vectors.ts` — Gate isolation cases on equality of unaffected observable output before and after each operation, including a nonempty-but-changed faulty sample.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8120@88a33aa00fd545f67a458aa6305d300b0caaaa16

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
