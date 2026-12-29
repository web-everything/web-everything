---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/observed.ts", "we:src/_includes/block-descriptions/record-table.njk", "we:conformance-vectors/__tests__/observed.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a conformance test whose later failed getter mutates an earlier nested read record, and asser… (from web-everything/web-everything#8169 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/observed.ts:2` — Add a conformance test whose later failed getter mutates an earlier nested read record, and assert that grading retains the original observation.
2. `we:src/_includes/block-descriptions/record-table.njk:106` — Map this guarantee to a repository-qualified named conformance test asserting empty-state visibility across both transitions while preserving container identity, and require that test in CI.
3. `we:conformance-vectors/observed.ts:32` — Add a named case to we:observed.test.ts where a later key changes an object inside a list, and one where it changes a value inside an object. For the class: a mutation-test gate on the published judge helpers (we:conformance-vectors/observed.ts and the judge functions) that fails on surviving mutants.
4. `we:conformance-vectors/observed.ts:56` — Add to we:observed.test.ts that an own `__proto__` key is not like {x:1}, and that a Date or a Set taken over is not like {}. The same mutation-test gate on we:conformance-vectors/observed.ts would find the whole class.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8169@ffd3150f1035ac8fbb31fbc3ad9284a41480b64a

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
