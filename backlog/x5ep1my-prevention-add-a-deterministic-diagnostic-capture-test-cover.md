---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/diagnostics/capture.ts", "we:tools/live-adapters/figures.mjs", "we:src/plateau/types/usage/usage.test.ts", "we:tools/live-adapters/lib.mjs", "we:live-hosted.js", "we:tools/live-adapters/adapters/usage.mjs", "we:scripts/worker-gate.test.mjs", "we:scripts/live-usage.test.mjs", "we:src/diagnostics/__tests__/capture.test.mjs", "we:tools/live-adapters/__tests__/figures.test.mjs", "we:tools/live-adapters/__tests__/lib.test.mjs", "we:./__tests__/live-hosted.test.mjs", "we:tools/live-adapters/adapters/__tests__/usage.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic diagnostic-capture test covering undefined and null stacks and asserting that each ev… (from plateauapp/plateau-app#359 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/diagnostics/capture.ts:56` — Add a deterministic diagnostic-capture test covering undefined and null stacks and asserting that each event reaches the buffer.
2. `we:tools/live-adapters/figures.mjs:521` — Add table-driven boundary tests covering every count represented by 'a few' and require acceptance only when the minimum possible counted-session total reaches five.
3. `we:src/plateau/types/usage/usage.test.ts:188` — Add the three named integration tests to the required suite, asserting the displayed date range and headline before and after the relevant transition.
4. `we:tools/live-adapters/lib.mjs:19` — Add deterministic filesystem-spy tests asserting descriptor identity, cumulative bytes read, rejection after growth, and descriptor closure on failure.
5. `we:live-hosted.js:267` — Add a deterministic fault-injection test to the required suite that fails one transaction and asserts a successful retry on the same object.
6. `we:live-hosted.js:267` — Add a named test in we:scripts/live-usage.test.mjs whose storage fails the first withdrawal transaction: expect 503 on /v1/usage and no line in the body, then 404 on the next request. As a class guard, run a mutation check over catch blocks in we:live-hosted.js that rethrow, in CI.
7. `we:tools/live-adapters/adapters/usage.mjs:77` — Add a named test with `options.lines` set and a store whose `keep` gives no day: expect no record at all, lines included. Building days and lines from one filtered list of kept days would leave only one place to guard.
8. `we:scripts/worker-gate.test.mjs:390` — Parse wrangler.toml with a TOML parser in this test and check LIVE_SESSION_LINES in every environment's vars, or at least allow an optional quote around the key in the pattern.
9. `we:src/diagnostics/capture.ts:42` — Take the header as known only where the stack starts with the error's name and message and a frame line or the end follows directly; otherwise treat the whole stack as words. Add the shortened message as a case to 'goes whole from a message shaped so' in we:src/diagnostics/capture-words.test.ts.
10. `we:src/plateau/types/usage/usage.test.ts` — Add a deterministic fake-clock regression test that mounts the headline, crosses the calendar boundary without receiving data, and asserts its updated text.
11. `we:tools/live-adapters/lib.mjs` — Add a deterministic filesystem-interaction test asserting one open and descriptor-based inspection and reading.
12. `we:src/plateau/types/usage/usage.test.ts` — Add a deterministic mounted-Now test that advances across Monday without delivering another snapshot and asserts the displayed headline changes.
13. `we:tools/live-adapters/lib.mjs` — Add deterministic filesystem-call tests asserting that fstat and every read use the opened descriptor and that cumulative requested bytes stay within the bound.
14. `we:scripts/live-usage.test.mjs` — Add a deterministic migration test seeded with base-format metadata lacking daysOnly; assert initial withdrawal, a resend request, and retention of the replacement across another object restart.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#359@412110b6141a0f8552723045404fc6304f61e9cb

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
