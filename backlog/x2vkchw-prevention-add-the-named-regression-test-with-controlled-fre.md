---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/pr-size-admission-own-code.test.mjs", "we:scripts/operations/file-item-io.mjs", "we:scripts/operations/operation-bindings.mjs", "we:scripts/operations/__tests__/file-item-io.test.mjs", "we:scripts/operations/__tests__/operation-bindings.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add the named regression test with controlled freshness inputs and run it in the automated test g… (from web-everything/web-everything#8203 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/pr-size-admission-own-code.test.mjs:18` — Add the named regression test with controlled freshness inputs and run it in the automated test gate.
2. `we:scripts/lib/__tests__/pr-size-admission-own-code.test.mjs` — Extend the automated integration test to assert both the retained call record and its location.
3. `we:scripts/operations/file-item-io.mjs:60` — Add a check:standards rule that every non-test caller of laneGuardDecision passes daemonCloneRoots explicitly, plus a 'refuses a daemon clone' case in we:scripts/lib/__tests__/pr-size-admission-own-code.test.mjs.
4. `we:scripts/operations/operation-bindings.mjs:486` — Add a binding test that resolves file-item with WE_FILE_ITEM_ROOT set to a lane with a reachable local bare origin, runs the card-branch sink, and asserts the card is pushed from that lane.
5. `we:scripts/lib/__tests__/pr-size-admission-own-code.test.mjs:18` — Add the named regression test with daemon exemption unset and assert filing refusal, preserved note, and review:pending.
6. `we:scripts/lib/__tests__/pr-size-admission-own-code.test.mjs` — Extend the named integration test to assert a matching file-item call record exists in the running program's log location.
7. `we:scripts/lib/__tests__/pr-size-admission-own-code.test.mjs:19` — Add the named regression test with controlled local freshness inputs and daemon management disabled, and require it in the automated test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8203@d980bb2a264d9ceddaab3fb205d88b0e418122ad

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
