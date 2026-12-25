---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/meter-limit.vectors.test.ts", "we:conformance-vectors/__tests__/meter-limit.fixture.ts", "we:conformance-vectors/meter.vectors.ts", "we:conformance-vectors/plain-parts-harness-contract.md", "we:src/_includes/block-descriptions/meter.njk", "we:conformance-vectors/__tests__/meter.vectors.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add deterministic boundary tests using the existing Drawing inputs and require them in CI. (from web-everything/web-everything#7982 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/meter-limit.vectors.test.ts:35` — Add deterministic boundary tests using the existing Drawing inputs and require them in CI.
2. `we:conformance-vectors/__tests__/meter-limit.fixture.ts` — Preserve element IDs in the model and gate reference resolution with matching-ID and mismatched-ID cases.
3. `we:conformance-vectors/__tests__/meter-limit.fixture.ts` — Add a CI case combining an unreadable value with a valid worded limit, and make the model reject nonfinite values before constructing a bar.
4. `we:conformance-vectors/meter.vectors.ts` — Add a piece-scoped attribute observation and a CI faulty sample that moves the marker to the wrong piece.
5. `we:conformance-vectors/plain-parts-harness-contract.md:9` — Maintain a requirement-to-test manifest checked in CI, with named browser tests or recorded manual checks for requirements outside the model.
6. `we:src/_includes/block-descriptions/meter.njk:35` — Add a resize step with a case such as said-beside-words-hidden-when-narrow and a faulty sample 'does not look again on a change of width'. As a gate, have check:standards require every MUST in a block's rules to map to a vector id or to an explicit not-graded entry that names a backlog item.
7. `we:conformance-vectors/__tests__/meter-limit.fixture.ts:283` — Add boundary samples (1.01 px off, 1.74 px reach) to the fault table, which the test already compares in full, and as a general gate require a just-outside sample for every numeric tolerance in a harness contract.
8. `we:conformance-vectors/__tests__/meter-limit.vectors.test.ts:36` — Add a deterministic parameterized boundary-test gate covering displacement at 1 and 1.01 pixels and extension at 1.75 and 1.74 pixels; this guard remains to be captured.
9. `we:conformance-vectors/__tests__/meter-limit.vectors.test.ts:36` — Add deterministic, parameterized boundary tests for each measurement tolerance and its documented exceptions.
10. `we:conformance-vectors/meter.vectors.ts:159` — Extend the deterministic vector matrix with matching and nonmatching ids, containment and root boundaries, and layout-driven visibility transitions, then require each case to reject its corresponding faulty sample.
11. `we:conformance-vectors/meter.vectors.ts:144` — Add deterministic vectors crossing limit presentation with missing value, unreadable value, and unreadable maximum, with assertions for line absence and required text order.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7982@9ec03efd5719302a56c60efd99fd87def4a84995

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
