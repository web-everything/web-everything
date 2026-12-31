---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/adapters/usage.mjs", "we:src/plateau/types/decisions/model.ts", "we:tools/live-adapters/usage-file.mjs", "we:tools/live-adapters/adapters/__tests__/usage.test.mjs", "we:src/plateau/types/decisions/__tests__/model.test.mjs", "we:tools/live-adapters/__tests__/usage-file.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic CI regression that reads different same-date totals through two stores without usage.… (from plateauapp/plateau-app#399 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/adapters/usage.mjs:149` — Add a deterministic CI regression that reads different same-date totals through two stores without usage.forget(), asserting each store retains its own totals; scope the runtime cache by store identity independently of the persisted format.
2. `we:src/plateau/types/decisions/model.ts:78` — Add a deterministic integration test opening a historical live snapshot with a deferred decision, asserting the headline, waiting list, and detail list all use the selected day.
3. `we:tools/live-adapters/usage-file.mjs:196` — Add a named case to we:scripts/live-usage-given.test.mjs: role of 5 with `on.helpers` given first, then all 7 other steps cleared, expecting at most 2 lines. As a class gate, add a mutation check over the clauses of `unsingled` and `addRoles` that requires a named test to redden for each.
4. `we:tools/live-adapters/adapters/usage.mjs:109` — Add a named case to we:scripts/live-usage-given.test.mjs: a kept day that is not before today at the moment the list is started anew, expecting no line of that day afterwards. The same mutation check over the guards of `linesKept` would catch the class.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#399@87c576f467458de46fba84c6c62a9777f64cdb72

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
