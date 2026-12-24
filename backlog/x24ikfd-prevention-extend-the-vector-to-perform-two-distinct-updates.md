---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/query-refresh.vectors.ts", "we:conformance-vectors/__tests__/query-refresh.fixture.ts", "we:conformance-vectors/query-refresh-harness-contract.md", "we:conformance-vectors/__tests__/query-refresh.vectors.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Extend the vector to perform two distinct updates and add a change-only announcement fault to the… (from web-everything/web-everything#7967 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/query-refresh.vectors.ts` — Extend the vector to perform two distinct updates and add a change-only announcement fault to the existing deterministic faulty-sample test gate.
2. `we:conformance-vectors/query-refresh.vectors.ts` — Add deterministic read-count assertions after filtering and a faulty sample that stops scheduling only after a filter change.
3. `we:conformance-vectors/__tests__/query-refresh.fixture.ts:339` — Add two faults, `refusal-keeps-rows` and `refusal-keeps-amount`, to the 403 and 404 cases. As a gate, the suite test should require one single-cause fault for each part of an either/or key, declared next to the key.
4. `we:conformance-vectors/query-refresh-harness-contract.md:202` — Add timer cases that follow a 403 or 404 with `filter`, `background` and `pause` and expect `oldDataShown: false`, or list the gap in the contract. As a gate, the suite test could require each redraw step to appear after a refusing `answer` in some vector, or in a declared exemption list.
5. `we:conformance-vectors/query-refresh.vectors.ts:131` — Add a `filterAfter` option to SampleOptions and a right page with a longer filter delay (for example 3 s) in `rightPages`. Then either declare a filter-read bound in the contract as a driver input, like saidWithin and handWithin, or derive the wait from that input.
6. `we:conformance-vectors/query-refresh-harness-contract.md:46` — Either pass an explicit staleness in every vector's open step, or add a right page in the fixture whose default staleness is `indicator`, plus a test that a missing staleness is never read as a value that hides data. A check that every vector reading `amount` after the fresh window has an explicit staleness would make this deterministic.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7967@4fccde9c8fb3011bed4835ef61d6f88ff61aabdf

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
