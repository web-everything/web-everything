---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:custom-elements.json", "we:conformance-vectors/detail-panel.vectors.ts", "we:src/_data/blocks/checkbox.json", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add a deterministic manifest-contract test that checks documented event bubbling and payload fiel… (from web-everything/web-everything#8134 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:custom-elements.json:8607` — Add a deterministic manifest-contract test that checks documented event bubbling and payload fields against emitted events.
2. `we:conformance-vectors/detail-panel.vectors.ts:108` — Add one whole-object `toEqual` assertion on a graded, failing judgement (for example abort-back-and-forth with readEveryRowAtOpen false and a wrong abortedReads), so any extra key reddens. For the class, run mutation testing on the changed lines of conformance-vectors judge functions as a gate.
3. `we:src/_data/blocks/checkbox.json:11` — Add a deterministic contract test resolving each implementedBy module and checking its declared exports against the supported Frontier UI version.
4. `we:custom-elements.json:8607` — Add an event contract test that observes tab-close on an ancestor and asserts the panel and trigger identities.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8134@764935ec8eb0f3bddb74b1c36238debc9c2568fd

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
