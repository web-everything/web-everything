---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/wip/signed-out.ts", "we:src/plateau/data/live.ts", "we:src/plateau/now-screen.ts", "we:src/wip/wip-source.ts", "we:src/wip/signed-out.test.ts", "we:src/wip/__tests__/signed-out.test.mjs", "we:src/plateau/data/__tests__/live.test.mjs", "we:src/plateau/__tests__/now-screen.test.mjs", "we:src/wip/__tests__/wip-source.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a parameterized regression test for all three WIP mounts that rejects background probes while retaini… (from plateauapp/plateau-app#320 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/wip/signed-out.ts:32` — Add a parameterized regression test for all three WIP mounts that rejects background probes while retaining the open connection and asserts an observable stale-data indication; run it in CI.
2. `we:src/plateau/data/live.ts:393` — Add a CI regression test with throwing sessionStorage methods that asserts live-data removal and a bounded reload count across repeated refused loads.
3. `we:src/plateau/data/live.ts:396` — Add a named case to we:src/plateau/sign-in.test.ts: sessionStorage throws, source is live, the site keeps refusing over several loads, and reload is called once. For the class: a mutation-test gate on changed guard lines (early returns) in src/plateau/data.
4. `we:src/plateau/now-screen.ts:123` — Run the existing silent-site test as a table over every screen that calls lateDelivery(), or move the `live || siteSilent()` condition into one helper and add a lint rule against calling lateDelivery() behind a hand-written state check.
5. `we:src/plateau/data/live.ts:390` — Extend that test: with the note already set and a stream open, assert the EventSource is closed and followers hear 'lost'. The same mutation gate on changed lines would catch the class.
6. `we:src/wip/signed-out.ts:32` — Have keepAsking count failures in a row and report 'silent' to the page, with a case in we:src/wip/signed-out.test.ts for a rejected request while the socket is open on all three pages.
7. `we:src/wip/wip-source.ts:85` — Extend the existing setItem check in we:fresh-page.test.ts, which we:stored-keys.ts says fails for a key in neither list, to cover src/wip. Then list `plateau:wip-requests` as live data, or keep only the person's own unsent entries.
8. `we:src/wip/signed-out.ts:31` — Add a deterministic deferred-response test with distinct heartbeat and stream values to the normal test gate.
9. `we:src/wip/signed-out.test.ts:60` — Add a parameterized CI test matrix covering 401, 403, and 200 gate HTML across the three WIP mounts, with assertions on the resulting display and reload count.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#320@ccf98b5dba65a1e1a6ef253ffb731dd383e7a43b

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
