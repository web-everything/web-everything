---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/needs-git-route.mjs", "we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/forge-slot-markers.mjs", "we:scripts/readiness/__tests__/needs-git-route.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs", "we:scripts/readiness/__tests__/forge-slot-markers.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a fixture with a single extensionless import that resolves to a pure file x while we:x.mjs us… (from web-everything/web-everything#7691 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/needs-git-route.mjs:150` — Add a fixture with a single extensionless import that resolves to a pure file `x` while `we:x.mjs` uses Git, and assert the selection is unproven. More generally, use a mutation-testing gate that requires each new guard line to turn a named test red.
2. `we:scripts/readiness/heavy-admission.mjs:1444` — Make RETIRED_REMOTE_HOSTS injectable, or test the selection predicate directly with a distinctMachine:false entry and assert it gets no retirement.
3. `we:scripts/readiness/forge-slot-markers.mjs:422` — Add a fixture that keeps the inode and mtime but changes the marker content (for example, rewrite it and then restore the mtime with utimes). Add another with a clock set before the decommission time. Assert the slot is kept in both.
4. `we:scripts/readiness/heavy-admission.mjs:1444` — Make the retired roster injectable into runWithRemoteDecision, or add a test-only seam. Add a test with {alias:'forge', distinctMachine:false} asserting that live telemetry and finishRun are still required. Longer term, a review lens: each boolean conjunct in a release or unlock predicate needs a negative-case test.
5. `we:scripts/readiness/needs-git-route.mjs:164` — Add a deterministic parameterized regression test for opposite quote characters in static imports, re-exports, and dynamic imports, with Git-using and pure helpers.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7691@7ebcbae14ec998edc9b2f8617c4661dff6b82d4c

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
