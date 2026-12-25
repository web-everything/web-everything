---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/record-series.fixture.ts", "we:src/_includes/block-descriptions/record-series.njk", "we:conformance-vectors/record-series-harness-contract.md", "we:conformance-vectors/record-series.vectors.ts", "we:conformance-vectors/__tests__/record-series.vectors.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Derive highInUpperHalf from the modeled scale and add a deterministic mutation check that include… (from web-everything/web-everything#7984 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/record-series.fixture.ts:270` — Derive highInUpperHalf from the modeled scale and add a deterministic mutation check that includes hidden values in the scale domain.
2. `we:src/_includes/block-descriptions/record-series.njk:19` — Add a vertical-position observation and a named conformance case asserting equal heights, with a faulty sample that displaces one equal reading.
3. `we:src/_includes/block-descriptions/record-series.njk:22` — Parameterize the no-limit case over empty and whitespace-only strings, and gate it with a mutation that removes trimming.
4. `we:conformance-vectors/record-series-harness-contract.md` — Add named component and page-integration tests for these guarantees, and maintain a checked guarantee-to-test manifest that records executable assertions rather than unnamed manual checks.
5. `we:conformance-vectors/__tests__/record-series.fixture.ts:237` — Compute `nowhere` from the model's own `name` and `text`, as `nameLacks` already does, and `highInUpperHalf` from the scale. As a gate: a check that fails when a fixture returns a key only from `expect` and fault flags.
6. `we:conformance-vectors/record-series.vectors.ts:116` — Add a case with a hidden lowest value and `from-lowest` (`nowhere` holds the hidden number, `text` the lowest visible one), and one with a hidden far value and a `limit` just over three times the visible farthest (`limitDrawn: false`), each with its faulty sample line.
7. `we:conformance-vectors/record-series.vectors.ts:88` — Add a written-as-text case with `<img src=x>` in `label`, `texts` and `empty` and a `noElement` key, as in the meter and badge suites. As a gate: a `check:standards` rule that every suite whose part takes host text has a written-as-text case or names it under 'Not graded'.
8. `we:conformance-vectors/record-series.vectors.ts:103` — Add a parameterized test covering empty strings, spaces, and tabs, with a fault sample that omits whitespace normalization.
9. `we:conformance-vectors/record-series.vectors.ts:117` — Add a horizontal-line observation and a faulty sample with unequal reading heights to the existing per-key fault gate.
10. `we:conformance-vectors/record-series-harness-contract.md:130` — Maintain a machine-checked requirement-to-test manifest that requires each behavioral guarantee to reference a named test and observable assertion, including integration tests.
11. `we:conformance-vectors/record-series.vectors.ts:165` — Add named timestamp-format boundary vectors and require a faulty sample accepting offset-free times to fail their exclusion assertions.
12. `we:conformance-vectors/record-series.vectors.ts:118` — Add a level-line observation and a faulty sample that gives equal readings unequal heights; require the existing named case to reject it.
13. `we:conformance-vectors/record-series-harness-contract.md:129` — Maintain a rule-to-named-test manifest enforced by a deterministic completeness check, including separate host integration tests for guarantees outside the isolated component harness.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7984@d895f97d929cb3d68c5fe76857fcadae3a665d0c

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
