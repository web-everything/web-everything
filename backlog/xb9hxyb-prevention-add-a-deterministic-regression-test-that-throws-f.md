---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/data/live.ts", "we:src/plateau/types/brief/reports-views.ts", "we:src/plateau/data/things-store.ts", "we:src/plateau/data/__tests__/live.test.mjs", "we:src/plateau/types/brief/__tests__/reports-views.test.mjs", "we:src/plateau/data/__tests__/things-store.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic regression test that throws from an initial follower notification and asserts that th… (from plateauapp/plateau-app#431 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/data/live.ts:1096` — Add a deterministic regression test that throws from an initial follower notification and asserts that the subscription is released.
2. `we:src/plateau/types/brief/reports-views.ts:229` — Add a deterministic regression test that fails report mounting, advances deferred work, and asserts that the names watch never starts.
3. `we:src/plateau/data/things-store.ts:112` — Add a test in we:taken.test.ts with a live source and a stand-in EventSource: a first listener inside a throwing `holding`, a second listener outside it, then assert that the stream stays open and that an `off` event still reaches the second. As a gate, a per-file changed-line mutation check on src/plateau/data would catch the class.
4. `we:src/plateau/types/brief/reports-views.ts:230` — Make the 'lets go of what it took' test run over every view in dataTypes with a broken record, counting open EventSources, timers and window or media listeners after unmount, instead of naming three pages.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#431@c4923f20a7d2a27d86590d1100af13fb24852171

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
