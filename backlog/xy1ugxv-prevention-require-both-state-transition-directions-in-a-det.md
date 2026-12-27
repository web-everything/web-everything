---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/button.vectors.ts", "we:conformance-vectors/__tests__/button.fixture.ts", "we:scripts/gen-wrapper/genWrapper.mjs", "we:src/_includes/block-descriptions/button.njk", "we:conformance-vectors/__tests__/button.vectors.test.mjs", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Require both state-transition directions in a deterministic conformance coverage matrix, with fau… (from web-everything/web-everything#8122 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/button.vectors.ts` — Require both state-transition directions in a deterministic conformance coverage matrix, with faulty samples that always set true.
2. `we:conformance-vectors/__tests__/button.fixture.ts` — Gate documented writable state properties on named property-setting vectors that assert both resulting state and event behavior.
3. `we:conformance-vectors/button.vectors.ts` — Require an explicit nondefault input for every attribute documented as ignored in a particular mode.
4. `we:conformance-vectors/button.vectors.ts` — Generate named acceptance cases from the supported address-category table and require each case to assert role and destination.
5. `we:conformance-vectors/button.vectors.ts` — Require a named native-click-count assertion for each activation method listed in BT-9.
6. `we:conformance-vectors/button.vectors.ts:76` — Add a case that refuses a scheme outside the well-known ones (for example blob: or an invented scheme) with the faulty sample "refuses only the schemes it knows to be bad". The existing test that ties every sample to a case then enforces it.
7. `we:conformance-vectors/button.vectors.ts:72` — Add a case that renders an https address and then sets a javascript: address, expecting anyRole null and partWords true, with the faulty sample "judges the address only when it is first drawn".
8. `we:conformance-vectors/button.vectors.ts:81` — Add cases for a relative address, http: and tel:, each with a faulty sample that refuses it.
9. `we:scripts/gen-wrapper/genWrapper.mjs:293` — Run the existing loose test over a list of all internal flags, loose and byProperty.
10. `we:src/_includes/block-descriptions/button.njk:43` — State in BT-8 that formaction is judged like href, or say in BT-10 that it is not judged and is the page's duty, and add a case for the choice.
11. `we:conformance-vectors/button.vectors.ts:73` — Add the property case and a deterministic coverage check requiring a property-assignment vector for each documented writable state property.
12. `we:src/_includes/block-descriptions/button.njk:41` — Add named vectors for the remaining categories and gate coverage against the documented allowed-address categories.
13. `we:conformance-vectors/button.vectors.ts` — Add the named cases and a deterministic coverage gate requiring explicit conflicting-input and property-update vectors for these declared state guarantees.
14. `we:conformance-vectors/button.vectors.ts` — Use a table-driven allowed-address test and gate coverage against the declared allowed categories.
15. `we:conformance-vectors/button.vectors.ts` — Require activation attempts and event-count assertions in conformance cases declaring controls inert, enforced by a deterministic vector check.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8122@5a9c8f285067c591c7553dada05e4703df843462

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
