---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/button.vectors.ts", "we:src/_includes/block-descriptions/button.njk", "we:conformance-vectors/__tests__/button.vectors.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic suite check requiring a controls-plus-pressed case, and a faulty sample that… (from web-everything/web-everything#8122 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/button.vectors.ts:68` — Add a deterministic suite check requiring a controls-plus-pressed case, and a faulty sample that removes disclosure precedence and must fail that case.
2. `we:conformance-vectors/button.vectors.ts:72` — Gate documented writable state properties on explicit property-setting vectors that assert resulting state and event silence; extend the fixture to model open.
3. `we:conformance-vectors/button.vectors.ts:58` — Add a deterministic transition-coverage gate requiring both boolean directions for each documented toggle, with always-true faulty samples required to fail.
4. `we:conformance-vectors/button.vectors.ts:71` — Add a vector with an unlisted scheme (for example custom: or vbscript:) and a faulty sample 'refuses only javascript and data', plus vectors for tel: and a relative address. As a gate, have a check require every suite with an address allowlist to include one unlisted-scheme refusal case.
5. `we:conformance-vectors/button.vectors.ts:71` — Add a vector such as address/set-later-is-judged-again (render an allowed href, set a javascript: href, expect anyRole null and partWords true) with a faulty sample 'judges the address only when first drawn'. As a gate, have a check require a set-step refusal case in any suite that has both a set step and an address rule.
6. `we:conformance-vectors/button.vectors.ts:92` — Add a vector native/disabled-control-tells-nothing with a faulty sample. As a gate, extend the suite's own meta-test so that each rule worded 'never' maps to a case for every kind of button.
7. `we:src/_includes/block-descriptions/button.njk:44` — State in BT-8 or BT-10 that formaction follows the same allowlist (or is not passed on), and add a vector with a javascript: formaction. As a gate, have a check flag a block rule that forwards native attributes without naming how URL-valued ones (href, formaction, action, src) are handled.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8122@311bd42846a5b5d96e32cd23d4bea9c82b940b8b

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
