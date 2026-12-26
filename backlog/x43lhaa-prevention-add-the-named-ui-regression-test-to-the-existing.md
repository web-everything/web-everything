---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/wip/glance/glance-requests-view.ts", "we:src/plateau/data/live.ts", "we:src/wip/wip-source.ts", "we:src/sign-in-gate.test.ts", "we:src/plateau/data/sign-in.ts", "we:src/wip/glance/__tests__/glance-requests-view.test.mjs", "we:src/plateau/data/__tests__/live.test.mjs", "we:src/wip/__tests__/wip-source.test.mjs", "we:src/plateau/data/__tests__/sign-in.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add the named UI regression test to the existing test gate, covering removal of the newest reply through… (from plateauapp/plateau-app#348 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/wip/glance/glance-requests-view.ts:290` — Add the named UI regression test to the existing test gate, covering removal of the newest reply through both discard and confirmation.
2. `we:src/plateau/data/live.ts:740` — Add a parameterized test named 'ignores stale open, sent, problem, and off events' in we:src/wip/signed-out-rest.test.ts, asserting unchanged delivery data, no obsolete notifications, and closure of the stale stream.
3. `we:src/wip/wip-source.ts:87` — A test that clicks the button of every notice with typed words present, through the real callers (watchSignIn and the devSource default), and expects one load. More durable: separate the 'load by itself' and 'person asked to load' callbacks in the type, so the guarded one cannot be given to a notice.
4. `we:src/plateau/data/live.ts:721` — A table test over every event name the stream registers (open, sent, snapshot, problem, off), run once with the end still noted and once after a new sign-in, asserting that nothing is handed on and that figures already up are gone. Deriving the names from the mock stream's registered handlers makes a new event fail until it is covered.
5. `we:src/sign-in-gate.test.ts:8` — Have the gate look for the addresses themselves (`/v1`, `/api/wip`, `/api/telemetry`) in any quoting, and for any EventSource or WebSocket construction, or route all live reads through one helper that takes the mark and have a lint rule forbid raw fetch, EventSource and WebSocket elsewhere. Add fixture strings for the spellings the pattern must catch.
6. `we:src/plateau/data/sign-in.ts:56` — Keep the ended state and the mark in one stored value, so that a single write changes both, or write the ended note again after the mark. Add a test that runs `siteAnswered` between the writes.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#348@83adf91ab46df0fbed04e03b6eb4a7f31ea04073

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
