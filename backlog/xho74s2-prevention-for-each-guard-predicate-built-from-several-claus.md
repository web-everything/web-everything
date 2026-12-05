---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lane-pool.mjs", "we:scripts/__tests__/lane-pool-stale-checkout.test.mjs", "we:scripts/__tests__/lane-pool.test.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Prevention — For each guard predicate built from several clauses, write each negative case as an otherwise-val… (from web-everything/web-everything#7797 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lane-pool.mjs:6313` — For each guard predicate built from several clauses, write each negative case as an otherwise-valid own-lease shape plus exactly one violating flag. Run a per-clause mutation check in CI.
2. `we:scripts/lane-pool.mjs:6313` — Add L3f rows that are otherwise a valid own-lease release (`--lane=1 --session=owner`) plus exactly one denied flag, in bare and `=` form, generated from the deny-list itself so a new flag gets a row automatically. A review lens should also require each deny-list entry to have a test that differs from a passing call only by that flag.
3. `we:scripts/__tests__/lane-pool-stale-checkout.test.mjs:234` — Add a deterministic parameterized test that observes the timeout supplied to each Git read for configured limits below and above 15000 ms.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7797@a817336fe2db18b77e9edfa0964ceb46e242db7a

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
