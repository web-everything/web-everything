---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/file-field.fixture.ts", "we:conformance-vectors/file-field.vectors.ts", "we:src/_includes/block-descriptions/file-field.njk", "we:conformance-vectors/file-field-harness-contract.md", "we:conformance-vectors/__tests__/file-field.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a table-driven regression gate covering both lifecycle paths for every setting that promises… (from web-everything/web-everything#8234 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/file-field.fixture.ts` — Add a table-driven regression gate covering both lifecycle paths for every setting that promises a warning.
2. `we:conformance-vectors/file-field.vectors.ts` — Require temporal conformance cases to assert the promised state at the specified callback boundary.
3. `we:src/_includes/block-descriptions/file-field.njk:14` — Gate each normative rule on a named executable test or a concrete planned implementation test with an observable assertion.
4. `we:src/_includes/block-descriptions/file-field.njk:7` — Add a regression gate using deliberately different page and browser languages for this guarantee.
5. `we:conformance-vectors/file-field.vectors.ts:382` — Add `valid: false`, `checkPasses: false` and a submit with `submits: [null]` to `button-error-seen-and-told`, plus a sample 'says the one button with a bad file is valid'. For the class: a suite check that every refusal case expecting `invalid: true` also observes `valid` or `submits`.
6. `we:conformance-vectors/file-field.vectors.ts:276` — Add `valid: false` or a submit with `submits: [null]` to these four cases, with one faulty sample each. The same suite check as for the first finding (a refusal case must observe `valid` or `submits`) would catch the class.
7. `we:conformance-vectors/file-field.vectors.ts:307` — Use `allTurned` and `allSeen` in the refused-file case too, and add a sample 'replaces only the characters U+202A to U+202E in the words about a refused file'.
8. `we:conformance-vectors/file-field-harness-contract.md:33` — In the contract, define the `sendsOnInput` listener as a capture listener on `window`, registered before the field is built. That is the earliest listener a page can have.
9. `we:conformance-vectors/file-field-harness-contract.md:725` — Add a web-only key such as `fileReads` with an empty expected list on `one-file` and one refused-file case, plus a sample 'reads the chosen file'. For the class: a check that every rule id on a block page has at least one case or a filed card.
10. `we:conformance-vectors/file-field.vectors.ts` — Add a deterministic coverage gate requiring initialization and update cases for guarantees applying to both attribute paths.
11. `we:conformance-vectors/file-field-harness-contract.md` — Gate each normative guarantee on a named test mapping, including a separate instrumented test where ordinary driver observations are insufficient.
12. `we:conformance-vectors/__tests__/file-field.fixture.ts:455` — Add a parameterized construction/update parity test for every attribute with a required warning.
13. `we:conformance-vectors/file-field.vectors.ts:238` — Add a driver observation and parameterized test that converts the displayed quantity to bytes and asserts it does not exceed max-size, allowing the documented freedom in decimal precision.
14. `we:src/_includes/block-descriptions/file-field.njk:14` — Require a named instrumented side-effect test for FF-8 before an implementation can claim full conformance.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8234@02770bfb7ad44cdbcece913ee8fe8b33b2f7c2e6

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
