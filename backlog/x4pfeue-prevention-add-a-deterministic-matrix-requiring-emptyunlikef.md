---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/progress.vectors.ts", "we:conformance-vectors/__tests__/meter-limit.fixture.ts", "we:conformance-vectors/__tests__/progress.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic matrix requiring emptyUnlikeFull for both parts in default and dark schemes,… (from web-everything/web-everything#8245 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/progress.vectors.ts:33` — Add a deterministic matrix requiring emptyUnlikeFull for both parts in default and dark schemes, with insufficient-contrast faulty samples for each.
2. `we:conformance-vectors/__tests__/meter-limit.fixture.ts:562` — Add separate visible-text assertions and a faulty sample that changes only visible words, alongside the existing accessible-value assertions.
3. `we:conformance-vectors/progress.vectors.ts:33` — Add an `empty-on-a-light-page` case with `emptyUnlikeFull` to `fillCases`, and a model test that every entry in `drawings` meets the 3:1 contrast between fill and track. For the class: a check:standards rule that each condition named in a MUST rule maps to a case id or to an explicit 'Not graded' entry.
4. `we:conformance-vectors/__tests__/meter-limit.fixture.ts:273` — Type `pageView`'s `is` parameter as `(sample: Sample) => boolean` instead of `string`, so an unlisted fault name fails the type check, and add a `said-beside-words-inside-the-part` case or a 'Not graded' entry in the contract.
5. `we:conformance-vectors/progress.vectors.ts` — Add a deterministic coverage assertion requiring emptyUnlikeFull checks and corresponding low-contrast faulty samples for both parts in light and dark schemes.
6. `we:conformance-vectors/progress.vectors.ts` — Require visible-text assertions in widening cases and add a faulty sample that changes only visible wording while preserving accessible values.
7. `we:conformance-vectors/progress.vectors.ts:31` — Add a deterministic coverage gate requiring empty/full contrast vectors for both default and dark schemes for each component.
8. `we:conformance-vectors/__tests__/meter-limit.fixture.ts:563` — Require separate visible-text and accessible-value assertions in widening vectors, with independent faulty samples checked by the existing sample-coverage gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8245@0cf11531a7454c717a1cf9a78527196e55510878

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
