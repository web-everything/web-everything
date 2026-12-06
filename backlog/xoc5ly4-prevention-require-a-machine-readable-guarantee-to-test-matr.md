---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/x851v16-standdown-release-record-clears-hold-bound-the-release-recor.md", "we:backlog/xim4si5-standdown-release-actor-enforcement-enforce-who-may-run-a-st.md", "we:backlog/xpyx6wi-lane-pool-launch-lane-isolation-b-fix-the-launch-lane-item-l.md"]
dateOpened: "2026-12-06"
tags: []
---

# Prevention — Require a machine-readable guarantee-to-test matrix and gate cards on named positive and negative… (from web-everything/web-everything#7799 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:backlog/x851v16-standdown-release-record-clears-hold-bound-the-release-recor.md:16` — Require a machine-readable guarantee-to-test matrix and gate cards on named positive and negative rows for each declared binding and failure condition.
2. `we:backlog/xim4si5-standdown-release-actor-enforcement-enforce-who-may-run-a-st.md:16` — Gate acceptance entries on a named executable or live check, its repository-qualified location where applicable, and an observable assertion; require separate mappings for temporal and incomplete-input guarantees.
3. `we:backlog/xpyx6wi-lane-pool-launch-lane-isolation-b-fix-the-launch-lane-item-l.md:16` — Gate universal test-plan claims on an explicit scenario inventory with unique test names and observable assertions, and require mappings for every acceptance and edge-case guarantee.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5473, finding 4 → #5590.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7799@06627feab5d7b472642e5a9f03c6057ab14f4b45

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
