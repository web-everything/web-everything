---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/data-state.vectors.ts", "we:src/_includes/block-descriptions/data-state.njk", "we:conformance-vectors/__tests__/data-state.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic regression case with different clock and from years, asserting the exact piec… (from web-everything/web-everything#8258 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/data-state.vectors.ts` — Add a deterministic regression case with different clock and `from` years, asserting the exact piece's `shown` value.
2. `we:src/_includes/block-descriptions/data-state.njk:95` — Add a parameterized regression gate covering `unknown` in each timestamp attribute, asserting its attribute-specific warning and aging behavior.
3. `we:src/_includes/block-descriptions/data-state.njk:95` — Add a case `unknown-is-no-word-for-from` with a faulty sample `takes unknown as a word of from too`. For the class: a standards check that each clause of a DS rule carries a marker naming at least one case, failing on a clause without one.
4. `we:src/_includes/block-descriptions/data-state.njk:95` — Add a case `full-beside-unread-with-older-data` with a faulty sample. For the class: a suite check that each new boolean attribute appears in at least one case with every state that can show its output.
5. `we:conformance-vectors/data-state.vectors.ts:1011` — Add a case `unknown-in-the-short-form` that expects `age-unknown` in both seen and told. The same suite check as for `full` (each new value crossed with the short form) would catch the class.
6. `we:src/_includes/block-descriptions/data-state.njk:95` — Add a parameterized regression test asserting acceptance or rejection of the exact unknown sentinel for each time attribute, including warned: true for from.
7. `we:src/_includes/block-descriptions/data-state.njk:95` — Add the named vector and a fault sample that incorrectly accepts `from="unknown"` without warning, enforced by the conformance test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8258@32a9252ccdff0bcc08df1c758318597a18d1c560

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
