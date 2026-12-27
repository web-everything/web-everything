---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/button.vectors.ts", "we:scripts/gen-wrapper/genWrapper.mjs", "we:src/_includes/block-descriptions/button.njk", "we:conformance-vectors/__tests__/button.vectors.test.mjs", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add the named property cases and faulty samples that ignore open assignments or remove pressed on… (from web-everything/web-everything#8122 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/button.vectors.ts:65` — Add the named property cases and faulty samples that ignore open assignments or remove pressed on false; require the existing faulty-sample gate to reject them.
2. `we:conformance-vectors/button.vectors.ts:58` — Add deterministic two-press conformance cases and faulty samples that always assign true, checked by the existing faulty-sample tests.
3. `we:conformance-vectors/button.vectors.ts:37` — Add conflicting-input cases and faulty samples that preserve those inputs; make their rejection part of the deterministic conformance test gate.
4. `we:conformance-vectors/button.vectors.ts:46` — Add the named activation case and a faulty sample that emits after the name disappears, enforced by the existing faulty-sample gate.
5. `we:conformance-vectors/button.vectors.ts:74` — Add vectors for vbscript:, an unknown scheme, tel: and a relative address, plus a faulty sample 'refuses only javascript and data'. As a gate: a check that any suite whose rule states an address allowlist includes a shared set of refused and allowed schemes in its vectors.
6. `we:conformance-vectors/button.vectors.ts:74` — Add the vectors 'address/set-later-is-refused' and 'address/allowed-then-refused' with a faulty sample 'judges the address only when first drawn'. As a gate: a check that every suite with an address-refusal rule and a 'set' step has at least one case that sets the address.
7. `we:conformance-vectors/button.vectors.ts:92` — Add the vector 'native/disabled-control-tells-nothing' with its own faulty sample. As a guard: a review-lens rule that a 'never' in a block rule needs one case for each kind the block defines.
8. `we:scripts/gen-wrapper/genWrapper.mjs:293` — Extend that test to loop over both internal flags, or keep internal flags under a Symbol key so that a JSON manifest cannot carry them at all.
9. `we:src/_includes/block-descriptions/button.njk:44` — State in BT-10 that formaction follows BT-8 and add a vector for it. As a gate: a shared list of address-carrying attributes (href, action, formaction, xlink:href, src) that check:standards requires any 'native attributes pass through' rule to refer to.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8122@dc997278005e2831bf5596be6875011768b7b99c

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
