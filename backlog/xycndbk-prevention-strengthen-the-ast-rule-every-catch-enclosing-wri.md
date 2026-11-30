---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lane-pool.mjs", "we:docs/agent/testing/lane-lease-renewal.md", "we:scripts/__tests__/lane-pool.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Strengthen the AST rule: every catch enclosing writeLeaseAtomic/withLaneLeaseMutation/claim write… (from web-everything/web-everything#7705 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lane-pool.mjs:5313` — Strengthen the AST rule: every catch enclosing writeLeaseAtomic/withLaneLeaseMutation/claim writes must contain a rethrow guarded on 'ELEASEMUTATIONRELEASE' (not merely mention a code), plus parameterize the soak's persistent-reaper hook across trim, reclaim and the refused-claim restore paths.
2. `we:scripts/lane-pool.mjs:5882` — Make takeMarkerIf's contention result distinct from 'not mine' (e.g. return a tri-state or throw for owner-operation give-backs) and add a lint/AST rule that owner-operation give-backs must not discard takeMarkerIf's result.
3. `we:docs/agent/testing/lane-lease-renewal.md:22` — Extend the AST rule in we:lane-pool-renew.test.mjs: every catch around withLaneLeaseMutation or writeLeaseAtomic must either rethrow ELEASEMUTATIONRELEASE or be explicitly allowlisted. Also add a per-command test (trim and reclaim) that injects a persistent `.reaping` claim and asserts the exit status and the 'action may already be applied' message.
4. `we:docs/agent/testing/lane-lease-renewal.md:23` — Add a deterministic parameterized integration test covering post-action release-error propagation through each documented caller, including assertions that processing stops.
5. `we:docs/agent/testing/lane-lease-renewal.md:21` — Add parameterized tests in we:web-everything/scripts/__tests__/lane-pool-renew.test.mjs named 'trim/reclaim/salvage stops after post-action mutation release failure', injecting persistent release failure and asserting failure reporting, preservation of the applied marker state, and no subsequent lane action.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7705@5f35860933d47885ac4d01a7654643a70c071af6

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
