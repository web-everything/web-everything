---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/blocks/autocomplete.json", "we:scripts/gen-cem.mjs", "we:custom-elements.json", "we:scripts/__tests__/gen-cem.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a machine-checked guarantee-to-test registry requiring each behavioral example guarantee to i… (from web-everything/web-everything#8370 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/blocks/autocomplete.json:67` — Add a machine-checked guarantee-to-test registry requiring each behavioral example guarantee to identify an existing named test; add the proposed cases wherever existing coverage cannot supply that mapping.
2. `we:scripts/gen-cem.mjs:245` — In cemModules, throw when a block whose implementedBy ends in .css also names a tagName or exports, with a test case for it in we:scripts/__tests__/gen-cem.test.mjs.
3. `we:custom-elements.json:329` — A test or check:standards rule that compares the module paths in we:custom-elements.json with those that cemModules gives for all blocks, and fails on a difference.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8370@d0323c38440ade85e1e760d0deee14c142851e86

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
