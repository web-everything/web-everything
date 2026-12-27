---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/button.vectors.ts", "we:src/_data/blocks/button.json", "we:src/_includes/block-descriptions/button.njk", "we:scripts/gen-wrapper/genWrapper.mjs", "we:conformance-vectors/__tests__/button.vectors.test.mjs", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add both reverse-transition cases and always-true faulty samples to the existing deterministic sa… (from web-everything/web-everything#8122 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/button.vectors.ts:58` — Add both reverse-transition cases and always-true faulty samples to the existing deterministic sample-to-case checks in we:web-everything/conformance-vectors/__tests__/button.vectors.test.ts.
2. `we:src/_data/blocks/button.json:31` — Extend the fixture to support open-property writes and add the named cases with corresponding faulty samples to we:web-everything/conformance-vectors/__tests__/button.vectors.test.ts, so the existing deterministic coverage checks enforce these input forms.
3. `we:conformance-vectors/button.vectors.ts:68` — Add vectors for one unlisted scheme, tel: and a relative address, with a faulty sample 'refuses only javascript and data'. As a gate, add a check:standards rule that a suite claiming an address allowlist holds at least one case for a scheme that is neither listed nor javascript:/data:.
4. `we:conformance-vectors/button.vectors.ts:51` — Add a case such as name/words-are-written-as-text (label and content '<b>x</b>', noElement ['b']) with a faulty sample. As a gate, add a check:standards rule that a suite rendering a visible-text attribute has a noElement case for that attribute.
5. `we:conformance-vectors/button.vectors.ts:68` — Add a vector address/later-address-is-judged-too (render an allowed href, then set a javascript one; expect anyRole null) with a faulty sample 'judges the address only once'.
6. `we:src/_includes/block-descriptions/button.njk:45` — State in BT-8 or BT-10 that formaction is judged like href, and add a vector for it. As a gate, add a check:standards rule that flags a block rule or manifest forwarding native attributes without naming the address-bearing ones, reusing the LIVE_FETCH_ATTRS list in we:scripts/lib/target-registry.mjs.
7. `we:scripts/gen-wrapper/genWrapper.mjs:665` — Extend the named coupled-property regression test to remove one prop while another supplied prop remains unchanged, asserting that the remaining supplied value wins.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8122@5bf0642ef2a2c8cd1944d0dd8852407c5170324d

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
