---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/adapters/order.mjs", "we:src/plateau/types/alerts/model.ts", "we:src/plateau/live-model.ts", "we:tools/live-adapters/serve.mjs", "we:tools/live-adapters/adapters/sessionmap.mjs", "we:tools/live-adapters/open-texts.mjs", "we:tools/live-adapters/adapters/backlog.mjs", "we:scripts/live-open-send.test.mjs", "we:tools/live-adapters/adapters/__tests__/order.test.mjs", "we:src/plateau/types/alerts/__tests__/model.test.mjs", "we:src/plateau/__tests__/live-model.test.mjs", "we:tools/live-adapters/__tests__/serve.test.mjs", "we:tools/live-adapters/adapters/__tests__/sessionmap.test.mjs", "we:tools/live-adapters/__tests__/open-texts.test.mjs", "we:tools/live-adapters/adapters/__tests__/backlog.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a deterministic CI test that instruments file reads and verifies the byte bound, including oversized… (from plateauapp/plateau-app#460 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/adapters/order.mjs:16` — Add a deterministic CI test that instruments file reads and verifies the byte bound, including oversized input.
2. `we:src/plateau/types/alerts/model.ts:178` — Gate CI on a named Alerts test covering fresh data and the same unchanged reading after the five-minute boundary.
3. `we:src/plateau/live-model.ts:271` — Add a deterministic Live-model regression test asserting exclusion of a removed job and preservation of an otherwise equivalent current job.
4. `we:tools/live-adapters/serve.mjs:170` — Loop over SENDER_ONLY in we:scripts/live-history.test.mjs: after a reading that fails, a newly connected sender must still get every field on that list.
5. `we:tools/live-adapters/adapters/sessionmap.mjs:165` — Extend the test 'is judged with every run that is inside a sum' with nodes that have parents, sizes small enough to raise the sums, and a `homeOf` entry. Assert the same held records as in the unfolded map.
6. `we:tools/live-adapters/open-texts.mjs:489` — Add a unit test of `openRecords` with a listed change, one step in the records and four other steps of that change only in `beside`. The step must stay held.
7. `we:tools/live-adapters/adapters/backlog.mjs:103` — Add one fixed case: the body '> quoted' followed directly by '# Title' gives no title.
8. `we:src/plateau/types/alerts/model.ts:179` — Add a case to we:alerts/problems.test.ts with `x-sourceAt` older than five minutes that expects 'Not picked up at <time>'.
9. `we:scripts/live-open-send.test.mjs:757` — A check that runs the added tests against the base source and lists those that stay green, so the description has to name them as added cover.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#460@f196aaed3f76a4e5b473a60ad38af03a4613c4b9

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
