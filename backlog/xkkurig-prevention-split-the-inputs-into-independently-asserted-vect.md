---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/button.vectors.ts", "we:src/_includes/block-descriptions/button.njk", "we:conformance-vectors/__tests__/button.vectors.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Split the inputs into independently asserted vectors and add faulty samples for ignored Enter and… (from web-everything/web-everything#8122 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/button.vectors.ts:86` — Split the inputs into independently asserted vectors and add faulty samples for ignored Enter and activating Space, checked by the existing faulty-sample test mechanism.
2. `we:conformance-vectors/button.vectors.ts:68` — Add deterministic reverse-transition vectors and always-on faulty samples to the existing conformance gate.
3. `we:conformance-vectors/button.vectors.ts:72` — Add the property-update vector and faulty setters to the deterministic conformance gate, mapping each declared state-setting API to its own observable test.
4. `we:conformance-vectors/button.vectors.ts:92` — Add a native disabled-state assertion and a faulty sample that suppresses events without forwarding disabled, enforced by the existing conformance gate.
5. `we:conformance-vectors/button.vectors.ts:74` — Add a vector for a scheme on neither list (e.g. `custom:docs` or `vbscript:`) with a faulty sample `refuses only javascript and data`, as detail-panel already does with `only javascript: is refused`. As a gate: a check:standards rule that any suite with an address-refusal case must include one refused scheme other than javascript/data.
6. `we:conformance-vectors/button.vectors.ts:74` — Add a vector that renders an allowed address, sets `href` to `javascript:alert(1)`, and expects `anyRole: null` and `partWords: true`, with a faulty sample `checks the address only when it is first drawn`. As a gate: a check:standards rule that a suite having both a `set`/`change` step and an address-refusal case must have a refusal case that uses that step.
7. `we:src/_includes/block-descriptions/button.njk:44` — Say in BT-8 or BT-10 that `formaction` follows BT-8, and add a vector for a refused `formaction`. As a gate: a check:standards rule that a block whose rules forward native attributes must name how URL-bearing ones (href, formaction, action, src) are judged, reusing the webdirectives attribute list.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8122@c03655a4bf73222d233988a2f35ddac10d414462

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
