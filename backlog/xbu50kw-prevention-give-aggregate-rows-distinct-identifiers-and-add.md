---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/agents/details.ts", "we:src/plateau/types/links-kept.test.ts", "we:src/plateau/types/after-review/views.ts", "we:src/plateau/types/flow/details.ts", "we:src/plateau/types/agents/__tests__/details.test.mjs", "we:src/plateau/types/after-review/__tests__/views.test.mjs", "we:src/plateau/types/flow/__tests__/details.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Give aggregate rows distinct identifiers and add a required regression test with a genuine “Other” kind p… (from plateauapp/plateau-app#402 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/agents/details.ts:111` — Give aggregate rows distinct identifiers and add a required regression test with a genuine “Other” kind plus overflow kinds, asserting the exact opened runs.
2. `we:src/plateau/types/links-kept.test.ts:38` — Require per-table link assertions after redraw, including a fixture where a table link duplicates a URL outside that table.
3. `we:src/plateau/types/after-review/views.ts:46` — Add a required test in we:src/plateau/types/after-review/figures-open.test.ts named “does not link sentence counts when their source is incomplete”, asserting visible counts and absent list links.
4. `we:src/plateau/types/agents/details.ts:112` — One test over all data types: for every list that takes an `of`, call it with a name no record holds and expect null, so any new list that echoes the address fails.
5. `we:src/plateau/types/links-kept.test.ts:18` — Remove the `research` filter from we:src/plateau/types/links-kept.test.ts once the other change lands and wrap the forecast table in `eachDrawing`; the existing test then guards every page.
6. `we:src/plateau/types/after-review/views.ts:46` — Add a deterministic test in we:src/plateau/types/after-review/figures-open.test.ts using explicitly incomplete sources, asserting that sentence counts remain visible without list links.
7. `we:src/plateau/types/flow/details.ts:173` — Add a deterministic fall-back timezone fixture to the named Flow test and assert equality between displayed totals and opened totals; share the aggregation logic.
8. `we:src/plateau/types/links-kept.test.ts:37` — Compare href frequency maps before and after redraw, and add a fixture with duplicate destinations where removing one link fails the named test.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#402@54fb39f8c13e3d2940738526e1e4bc7802166683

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
