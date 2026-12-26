---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/detail-panel.coverage.json", "we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic coverage gate requiring each new behavioral guarantee to map to a named execu… (from web-everything/web-everything#8092 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/detail-panel.coverage.json:305` — Add a deterministic coverage gate requiring each new behavioral guarantee to map to a named executable test and a rejected faulty sample, including separate samples for independently promised triggers such as pointer and focus.
2. `we:conformance-vectors/detail-panel.vectors.ts:53` — Validate that every array index contains a well-formed read before traversal, and gate changes with named regression cases for leading, interior, and trailing holes that require a failed judgement without exceptions.
3. `we:conformance-vectors/detail-panel.coverage.json:304` — Add a `readsUnderFocus` faulty sample and a case that focuses a far row and asks `readsBegun`. As a gate, let a coverage entry carry both `cases` and a `partlyNotTested` reason, and have the coverage test require that reason when the contract's limits name an untested half.
4. `we:conformance-vectors/detail-panel.coverage.json:310` — File one card for cases on late load, filter or sort, an unlisted `open`, and a page opened on an address. As a gate, have the coverage test require each `notTested` entry to name a backlog card id, so a declared gap cannot stay without an owner.
5. `we:conformance-vectors/detail-panel.coverage.json` — Require separate trigger entries in the coverage manifest and gate each on an executable named test and faulty sample.
6. `we:conformance-vectors/detail-panel.coverage.json` — Add a coverage gate rejecting newly introduced behavioral guarantees marked `notTested` without a named executable test.
7. `we:conformance-vectors/detail-panel.coverage.json` — Gate new `notTested` behavioral entries on adding a named test with recorded-read assertions.
8. `we:conformance-vectors/detail-panel.coverage.json` — Gate new `notTested` behavioral entries on a named test that observes the promised behavior.
9. `we:conformance-vectors/detail-panel.coverage.json` — Gate new `notTested` behavioral entries on a named test and corresponding faulty sample.
10. `we:conformance-vectors/detail-panel.coverage.json` — Gate new `notTested` behavioral entries on a named test observing startup reads.
11. `we:conformance-vectors/detail-panel.coverage.json` — Require named sorting and filtering cases in a coverage matrix, and gate them on assertions using updated visible positions.
12. `we:conformance-vectors/detail-panel.coverage.json` — Add a deterministic coverage gate requiring every new behavioral guarantee to reference a named test and observable assertion; require separate mappings for independently triggered behaviors such as hover and focus, then add the seven cases with faulty samples.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8092@cada12980f6c9e144f9561fe481b2ba0fad00bdb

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
