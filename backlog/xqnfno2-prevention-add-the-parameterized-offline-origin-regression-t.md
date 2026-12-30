---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lane-pool.mjs", "we:scripts/lib/lane-git-hardening.mjs", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/lib/__tests__/lane-git-hardening.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add the parameterized offline-origin regression test to we:scripts/__tests__/lane-pool-reclaim.te… (from web-everything/web-everything#8170 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lane-pool.mjs:6515` — Add the parameterized offline-origin regression test to we:scripts/__tests__/lane-pool-reclaim.test.mjs and require it in the existing test gate.
2. `we:scripts/lane-pool.mjs:1858` — Have broughtByFetch return the verified commit id and pass that id to checkout and reset. Add a check:standards rule for we:scripts/lane-pool.mjs that rejects `reset --hard` or `checkout -B` with a refs/remotes/origin/ name, and run the late-ref test for refresh, acquire and siblings too.
3. `we:scripts/lane-pool.mjs:1828` — Add a named test to we:lane-pool-refresh-guard.test.mjs with a git stand-in that writes a live lease during `fetch`, asserting that HEAD and files stay and the output says 'taken during the fetch'. As a class guard, run a mutation check over the skip branches in refreshLane.
4. `we:scripts/lib/lane-git-hardening.mjs` — Add a deterministic, table-driven regression test covering global aliases with absolute and relative destinations, asserting both origin comparison and the restored address; include it in the existing test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8170@a9b2ca9999d5f1a461243f72619bffe39306db07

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
