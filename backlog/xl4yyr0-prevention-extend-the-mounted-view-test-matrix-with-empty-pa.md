---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/services/views.ts", "we:src/plateau/types/alerts/sheets/details.ts", "we:src/plateau/types/changes/views.ts", "we:src/plateau/types/services/__tests__/views.test.mjs", "we:src/plateau/types/alerts/sheets/__tests__/details.test.mjs", "we:src/plateau/types/changes/__tests__/views.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Extend the mounted-view test matrix with empty partial/late snapshots and pool-only Services snapshots, a… (from plateauapp/plateau-app#403 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/services/views.ts:151` — Extend the mounted-view test matrix with empty partial/late snapshots and pool-only Services snapshots, asserting the rendered notices.
2. `we:src/plateau/types/alerts/sheets/details.ts:39` — Add a named test, 'opens each kind’s 24-hour contributors and partitions Other kinds', using seven kinds and boundary-hour records; assert exact entry identities and displayed repeat counts.
3. `we:src/plateau/types/changes/views.ts:153` — Extend the generic 'a figure that opens a list' test in we:src/plateau/data/detail-walk.test.ts to every data type that has `opens.lists`, taken from the registry, with a named exception list for sums, so a new linked figure is compared by default.
4. `we:src/plateau/types/alerts/sheets/details.ts:84` — Move the filter into we:alerts/model.ts and use it in both places, and have the walk test compare each exempted sum tile with the sum of countOf over its list instead of skipping it.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#403@954bcef0ca43eae0725e0854603272a45029a013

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
