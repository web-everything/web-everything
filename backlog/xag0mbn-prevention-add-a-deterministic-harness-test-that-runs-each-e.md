---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/disclosure.vectors.ts", "we:conformance-vectors/badge.vectors.ts", "we:conformance-vectors/card.vectors.ts", "we:conformance-vectors/progress.vectors.ts", "we:conformance-vectors/plain-parts-harness-contract.md", "we:src/_includes/block-descriptions/record-lanes.njk", "we:conformance-vectors/meter.vectors.ts", "we:conformance-vectors/__tests__/disclosure.vectors.test.mjs", "we:conformance-vectors/__tests__/badge.vectors.test.mjs", "we:conformance-vectors/__tests__/card.vectors.test.mjs", "we:conformance-vectors/__tests__/progress.vectors.test.mjs", "we:conformance-vectors/__tests__/meter.vectors.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a deterministic harness test that runs each explicitly permitted representation against the v… (from web-everything/web-everything#7953 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/disclosure.vectors.ts:76` — Add a deterministic harness test that runs each explicitly permitted representation against the vector and requires both to pass.
2. `we:conformance-vectors/badge.vectors.ts:11` — Gate the suite with named default, whitespace, and accessible-name cases, backed by deliberately incorrect adapter fixtures.
3. `we:conformance-vectors/card.vectors.ts:13` — Add an executable requirement-to-vector map for CD-1 and CD-2, including driver observations for child identity and header absence.
4. `we:conformance-vectors/progress.vectors.ts:11` — Gate both suites with a shared input-state matrix covering omitted defaults, non-finite numbers, missing labels, invalid maxima, both range ends, and explicit value-text precedence.
5. `we:conformance-vectors/disclosure.vectors.ts:14` — Require executable DC-3 through DC-7 coverage mappings and browser fixtures that independently violate each mapped assertion.
6. `we:conformance-vectors/plain-parts-harness-contract.md:13` — Extend the driver with post-render mutation, event, and piece-qualified observations, then gate each shared guarantee with a deliberately nonconforming fixture.
7. `we:src/_includes/block-descriptions/record-lanes.njk:8` — Require changed normative formatting requirements to reference executable golden-output cases, including same-year and cross-year fixtures.
8. `we:conformance-vectors/disclosure.vectors.ts:74` — Add vectors such as disclosure/count/unreadable-written-as-text, meter/unreadable/value-written-as-text and progress/unreadable/value-written-as-text, with the input `<img src=x>` and an expectation of missing: 'unreadable' and noElement: ['img']. Then add a check:standards rule that every attribute a block page allows to be drawn has a vector in its suite with markup input and a noElement expectation.
9. `we:conformance-vectors/disclosure.vectors.ts:75` — Add a named harness test accepting unreadable-count messaging both with and without the original input, and map required assertions to MUST requirements.
10. `we:conformance-vectors/plain-parts-harness-contract.md:62` — Add card/heading/preserves-body-tooltip and scope the tooltip check to the host and generated heading markup.
11. `we:conformance-vectors/badge.vectors.ts:12` — Gate the suite with a rule-to-case matrix covering omitted, empty, whitespace, valid, and invalid inputs, including each accepted tone and the no-name assertion.
12. `we:conformance-vectors/card.vectors.ts:14` — Add a deterministic coverage matrix for CD-1 through CD-5, with node-identity assertions and parameterized heading boundary/default cases.
13. `we:conformance-vectors/progress.vectors.ts:12` — Gate PG-1 through PG-5 against named parameterized cases, including progress/range/default-max-is-1, progress/unreadable/nonfinite, progress/unreadable/max-without-value, progress/range/preserves-valuetext, and progress/name/absent.
14. `we:conformance-vectors/meter.vectors.ts:12` — Generate shared range cases for both suites and require meter/range/below-zero-keeps-the-words, meter/range/preserves-valuetext, meter/unreadable/nonfinite, and meter/name/absent.
15. `we:conformance-vectors/disclosure.vectors.ts:14` — Require named browser cases for every DC-1 through DC-7 branch, including disclosure/focus/closed-content-unreachable, disclosure/events/native-toggle-does-not-bubble, and disclosure/state/piece-open-controls-state, plus parameterized count, content, and grouping cases.
16. `we:conformance-vectors/plain-parts-harness-contract.md:23` — Require a harness/negative-control/<key> test for every observation key before accepting harness results, and named lifecycle tests for each part's draw-once behavior.
17. `we:src/_includes/block-descriptions/record-lanes.njk:8` — Add named record-lanes/window/same-year-retains-year and record-lanes/window/cross-year-retains-both-years cases, and gate new normative clauses on test mappings.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7953@40de0c54738166432202861157351d98da1d5268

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
