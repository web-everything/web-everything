---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/gen-cem.test.mjs", "we:src/_includes/block-descriptions/autocomplete.njk", "we:conformance-vectors/record-plan.vectors.ts", "we:conformance-vectors/__tests__/record-plan.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic metadata assertion that separately checks the dropdown value attribute and pr… (from web-everything/web-everything#8364 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/gen-cem.test.mjs:147` — Add a deterministic metadata assertion that separately checks the dropdown value attribute and property, including changedByUse and reflects.
2. `we:src/_includes/block-descriptions/autocomplete.njk:30` — Execute the example in a deterministic test harness and assert suggestion filtering and navigation decisions independently, including valid relative URLs.
3. `we:conformance-vectors/record-plan.vectors.ts:103` — Add `nowhere` with a distinctive user name and password to `resolvedButRefused` and `reading/refused-addresses`, plus a faulty sample that echoes a refused address. As a gate, a suite test that requires a `nowhere` entry in every vector whose input holds an address with a user name or password.
4. `we:src/_includes/block-descriptions/autocomplete.njk:31` — A test that takes the find-box script out of we:src/_includes/block-descriptions/autocomplete.njk, runs it with a stubbed page, and asserts that script, data, blob, other-origin and credential addresses are neither offered nor followed. More widely, a check:standards rule that an example calling `location.assign` or `location.replace` must have such a test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8364@f42531e2540641bb51c4a0783e19bc2a08d661a8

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
