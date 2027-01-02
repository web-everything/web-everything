---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/behaviours-harness-contract.md", "we:conformance-vectors/record-list-harness-contract.md", "we:conformance-vectors/contexts-harness-contract.md"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic driver test that injects an intervening frame and asserts an incomplete resul… (from web-everything/web-everything#8363 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/behaviours-harness-contract.md:48` — Add a deterministic driver test that injects an intervening frame and asserts an incomplete result, paired with a no-intervening-frame control, and require it in the conformance test gate; this guard needs backlog capture.
2. `we:conformance-vectors/record-list-harness-contract.md:45` — A test in we:record-list.vectors.test.ts that parses the at-once keys from the `set`, `set-list`, `set-rows` and `render-figure` steps and compares them with the keys the model reads at once for that step. This PR already does the same for the `calls` row in we:contexts.vectors.test.ts. Add one faulty sample that shows a heading set while hidden until the redraw.
3. `we:conformance-vectors/contexts-harness-contract.md:617` — Add a right-or-wrong sample to the contexts model: an allow list that takes an unparsable scheme for a relative address and removes one control character only. It must fail the repeated-character cases, and the sentence can then name it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8363@7346b8b39c2c7f38c94a23b568476bb552ceb4b0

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
