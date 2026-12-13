---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/red-team-dispatch-queue.mjs", "we:scripts/lib/__tests__/red-team-dispatch-queue.test.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Prevention — Add a two-tick case (tick 1 live read throws, tick 2 reads cleanly and the PR is held for capacit… (from web-everything/web-everything#7845 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/red-team-dispatch-queue.mjs:285` — Add a two-tick case (tick 1 live read throws, tick 2 reads cleanly and the PR is held for capacity; expect no `evidence-unreadable`). For the class, have the prep's mutant list include reset, restore and commit for every new piece of per-tick state, ideally checked by a changed-line mutation gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7845@2b73899293d0f67713a5c0d03e6109079369d67b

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
