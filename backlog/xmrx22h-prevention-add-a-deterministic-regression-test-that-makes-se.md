---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/wip/wip-source.ts", "we:src/wip/wip-mount.test.ts", "we:src/wip/glance/glance-mount.ts", "we:src/plateau/data/live.ts", "we:src/plateau/now-screen.ts", "we:src/wip/wip-view.ts", "we:src/wip/__tests__/wip-source.test.mjs", "we:src/wip/glance/__tests__/glance-mount.test.mjs", "we:src/plateau/data/__tests__/live.test.mjs", "we:src/plateau/__tests__/now-screen.test.mjs", "we:src/wip/__tests__/wip-view.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a deterministic regression test that makes sessionStorage access throw and asserts the intended first… (from plateauapp/plateau-app#320 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/wip/wip-source.ts:84` — Add a deterministic regression test that makes sessionStorage access throw and asserts the intended first-sign-out recovery behavior.
2. `we:src/wip/wip-mount.test.ts` — Gate the heartbeat with assertions using independent requirement values: no request at 59,999 milliseconds and one at 60,000; include an ASK_MS mutation in automated mutation checks.
3. `we:src/wip/glance/glance-mount.ts:228` — Put the periodic sign-in question in one shared helper used by every openLive caller, and add a check:standards rule that a file calling openLive must also use that helper.
4. `we:src/plateau/data/live.ts:396` — Add a we:sign-in.test.ts case with a throwing sessionStorage that asserts at most one reload, and run changed-line mutation testing on we:src/plateau/data/live.ts and we:sign-in.ts as a gate.
5. `we:src/wip/wip-source.ts:81` — Extend the /wip case in we:sign-in.test.ts with the real codePage output from we:worker.js and a sign-in, answer, ended-again sequence; enforce through changed-line mutation testing.
6. `we:src/plateau/now-screen.ts:123` — Move the 'state is live or the site is silent' decision into one function in we:src/plateau/data/live.ts that every screen calls, with one test on it, and lint against calling lateDelivery() directly from screens.
7. `we:src/wip/wip-mount.test.ts:122` — Make the named test a deterministic contract gate by asserting no probe before 60,000 elapsed milliseconds and a probe at 60,000, independently of ASK_MS.
8. `we:src/wip/wip-view.ts:750` — Add a deterministic test named 'keeps newer live data when a sign-in probe returns older data' that delivers distinct stream and probe snapshots and asserts the newer rendered values remain.
9. `we:src/wip/wip-view.ts:754` — Add a deterministic mounted-view regression test that rejects background requests while the live connection stays open and asserts that retained data is visibly marked old.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#320@8a4b7d2fa8ee8646f5a2842f5d564c6e57ca1e9f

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
