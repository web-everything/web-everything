---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/picture-pair.njk", "we:conformance-vectors/picture-pair-harness-contract.md", "we:conformance-vectors/picture-pair.vectors.ts", "we:conformance-vectors/__tests__/picture-pair.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Define the fallback and add a deterministic transition test covering press, hold, close, and the… (from web-everything/web-everything#8007 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/picture-pair.njk:35` — Define the fallback and add a deterministic transition test covering press, hold, close, and the resulting focus.
2. `we:conformance-vectors/picture-pair-harness-contract.md:170` — Add a requirement-to-named-test manifest checked by CI, including observable assertions for every behavioral guarantee; model-key coverage alone must not satisfy that gate.
3. `we:conformance-vectors/picture-pair.vectors.ts:142` — Gate the motion requirement against a transition matrix covering opening, switching, enlarging, and closing, with a closing-only faulty sample.
4. `we:conformance-vectors/picture-pair.vectors.ts:83` — Add deterministic vector coverage for omitted versus invalid dimensions and for interaction in each declared loading state.
5. `we:src/_includes/block-descriptions/picture-pair.njk:11` — A check:standards rule: each block with a conformance suite that renders author text must cite RV-10 and have at least one vector whose text input contains markup, with a noElement-style key, or carry an explicit opt-out.
6. `we:conformance-vectors/picture-pair.vectors.ts:133` — Give the shared `secret` picture a darkSrc, list that file in `unseen`, and run held/in-the-large-view once with colorScheme dark. As a gate, a suite test that every address-bearing field of Picture (src, darkSrc) is set on at least one held entry and listed in its `unseen`.
7. `we:conformance-vectors/picture-pair-harness-contract.md:23` — Let `hold` run in any state and add two cases: hold with the view closed, and add a held figure, both observing drawn, controls and unseen. As a review lens, each rule that 'takes effect at once' needs a case per state of the part, or a line under 'Not graded'.
8. `we:conformance-vectors/picture-pair.vectors.ts:136` — Add `text: [held]` to held/without-script and to the matching faulty-sample line. As a gate, a suite test that every case with a held entry observes the held words through `text` or `largeText`.
9. `we:conformance-vectors/picture-pair-harness-contract.md` — Add a deterministic coverage-manifest gate requiring each behavioral guarantee to reference a named test and its observable assertion; separately identify named manual checks where automation is unsuitable.
10. `we:conformance-vectors/picture-pair.vectors.ts:85` — Add a fixed-fallback faulty sample and require it to fail the pending-image case through the existing faulty-sample gate.
11. `we:conformance-vectors/picture-pair.vectors.ts:85` — Add a pending-image activation vector and a faulty sample that disables pending controls, enforced by the existing faulty-sample gate.
12. `we:conformance-vectors/picture-pair-harness-contract.md:173` — Add a machine-readable guarantee-to-named-case manifest and a deterministic gate requiring each behavioral guarantee to map to an assertion, including guarantees currently listed as not graded.
13. `we:conformance-vectors/picture-pair.vectors.ts:85` — Require the guarantee-to-case gate to map pending-state pressability to an interaction assertion and a corresponding disabling fault sample.
14. `we:conformance-vectors/picture-pair.vectors.ts:82` — Add independent dimension-validation fault samples and require named cases to reject each sample through the existing faulty-sample gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8007@3be2566511d67316d65ae210f2e0c1c1fd75512a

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
