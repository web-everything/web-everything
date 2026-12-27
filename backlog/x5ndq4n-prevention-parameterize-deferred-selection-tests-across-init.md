---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/segmented-control.fixture.ts", "we:conformance-vectors/notification-harness-contract.md", "we:conformance-vectors/notification.vectors.ts", "we:conformance-vectors/checkbox.vectors.ts", "we:src/_data/blocks/checkbox.json", "we:conformance-vectors/segmented-control.vectors.ts", "we:src/_includes/block-descriptions/segmented-control.njk", "we:src/_includes/block-descriptions/notification.njk", "we:src/_includes/block-descriptions/checkbox.njk", "we:conformance-vectors/__tests__/notification.vectors.test.mjs", "we:conformance-vectors/__tests__/checkbox.vectors.test.mjs", "we:conformance-vectors/__tests__/segmented-control.vectors.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Parameterize deferred-selection tests across initial attributes, changed attributes, and property… (from web-everything/web-everything#8126 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/segmented-control.fixture.ts` — Parameterize deferred-selection tests across initial attributes, changed attributes, and property assignments, including cancellation by a subsequent choice.
2. `we:conformance-vectors/__tests__/segmented-control.fixture.ts` — Add a parameterized selection-entry-point test matrix covering disabled controls and disabled target options.
3. `we:conformance-vectors/__tests__/segmented-control.fixture.ts` — Parameterize modifier tests across all handled keys and add a browser-observable scroll assertion to Space conformance.
4. `we:conformance-vectors/notification-harness-contract.md:152` — Require every new behavioral rule clause to map to a named vector and observable assertion in a machine-checked coverage manifest.
5. `we:conformance-vectors/notification.vectors.ts:66` — Test aliases against their canonical values across all severity-dependent observations, including omitted defaults.
6. `we:conformance-vectors/checkbox.vectors.ts:80` — Run the mixed-state transition assertions through a parameterized activation-method matrix.
7. `we:src/_data/blocks/checkbox.json` — Parameterize shared input-family contract tests over each component exposing those capabilities and require a named coverage mapping for new public members.
8. `we:conformance-vectors/segmented-control.vectors.ts:93` — Add cases that set a disabled option by property, by attribute and by adding it later, each with a faulty sample, or list the paths under 'Not graded' for SG-5. As a class guard, run a mutation check over the *.fixture.ts models that fails when a conditional can be removed without a test turning red.
9. `we:conformance-vectors/checkbox.vectors.ts:99` — Add a group case with a disabled option that is on and expect `sent` without it, plus a faulty sample 'sends a disabled box of a group'. The same mutation check over the *.fixture.ts models would find this class of undefended condition.
10. `we:src/_includes/block-descriptions/segmented-control.njk:13` — Add a scroll-position observation and faulty sample, then use the existing deterministic faulty-sample tests to require detection.
11. `we:src/_includes/block-descriptions/segmented-control.njk:14` — Add table-driven cases covering attribute/property provisioning and intervening reader/page choices, with faulty samples required to fail each branch.
12. `we:src/_includes/block-descriptions/notification.njk:24` — Add a warning observable and a silent-fallback faulty sample, enforced by the existing faulty-sample tests.
13. `we:conformance-vectors/segmented-control.vectors.ts:142` — Add the named transition cases and faulty samples, then require each SG-4 transition to map to an assertion in the existing sample-coverage gate.
14. `we:conformance-vectors/__tests__/segmented-control.fixture.ts:183` — Add a parameterized disabled-state transition matrix covering property, attribute, pointer, and keyboard selection, with corresponding faulty samples.
15. `we:src/_includes/block-descriptions/notification.njk:24` — Add a warning observation and parameterized invalid-versus-omitted input cases, enforced by the existing faulty-sample mapping tests.
16. `we:src/_includes/block-descriptions/segmented-control.njk:16` — Add scroll-position observations and a faulty sample that permits default Space scrolling, with browser-driver coverage required for that key.
17. `we:src/_includes/block-descriptions/checkbox.njk:33` — Parameterize preservation cases over non-state-setting attributes and require an explicit tested exception for attributes that intentionally change state or focusability.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8126@a7beee18a767818fbe7844b5546f65ca29f28051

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
