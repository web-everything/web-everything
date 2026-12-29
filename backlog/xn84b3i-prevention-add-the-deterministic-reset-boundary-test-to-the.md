---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/claude-limit-hold.mjs", "we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs", "we:scripts/lib/provider-quota-hold.mjs", "we:scripts/operations/review-job.mjs", "we:scripts/lib/__tests__/claude-limit-hold.test.mjs", "we:scripts/lib/__tests__/provider-quota-hold.test.mjs", "we:scripts/operations/__tests__/review-job.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add the deterministic reset-boundary test to the required test suite. (from web-everything/web-everything#8163 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/claude-limit-hold.mjs` — Add the deterministic reset-boundary test to the required test suite.
2. `we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs` — Gate the schedule with deterministic clock-driven assertions for exact retry deadlines.
3. `we:scripts/lib/claude-limit-hold.mjs` — Require a deterministic shared-store claim test that counts successful claims across independent hold instances.
4. `we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs` — Add a deterministic dispatch integration test covering both matching and changed heads against the same persisted hold.
5. `we:scripts/lib/claude-limit-hold.mjs:53` — Clamp on read: treat a hold whose `until` is more than CLAUDE_LIMIT_MAX_HOLD_MS ahead, or whose `nextAt` is more than CLAUDE_PAUSE_MAX_MS ahead, as unreadable, and cap a future mtime at now. Add table tests for each far-future field, and a shared persisted-hold validator that requires a maximum duration.
6. `we:scripts/lib/claude-limit-hold.mjs:164` — Add two named tests: no alert after the second failed start and exactly one after the third; and a `publish` that throws once, followed by exactly one alert on the next start. A mutation check on exported threshold constants would catch this class.
7. `we:scripts/lib/claude-limit-hold.mjs:44` — Add one assertion to the existing digest test: `claudeAccountId({ exec: exec({ loggedIn: true }) })` is null.
8. `we:scripts/lib/provider-quota-hold.mjs:97` — Add a deterministic CI test asserting the complete pause sequence, including repeated attempts at the cap.
9. `we:scripts/lib/claude-limit-hold.mjs` — Gate changes with a deterministic contention test using separate hold instances sharing one state file.
10. `we:scripts/lib/claude-limit-hold.mjs` — Add a clock-controlled CI test covering an unknown account before and at a known reset.
11. `we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs` — Assert zero alerts after failures one and two, one after failure three, and no additional alerts thereafter in CI.
12. `we:scripts/operations/review-job.mjs:2135` — Add a deterministic integration test using the real hold store that changes the head, records its held start, and asserts subsequent dispatch suppression and zero seat starts.
13. `we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs` — Add deterministic tests asserting attempts at exactly 1, 3, 7, and 11 elapsed hours, refusal immediately before each deadline, and exactly one successful claim by competing callers.
14. `we:scripts/lib/claude-limit-hold.mjs` — Add a deterministic boundary test with account() returning null, asserting both gate and dispatch behavior immediately before and at the reset deadline.
15. `we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs` — Add a named integration test that holds head A, admits one job for head B, asserts no seats start, and then rejects subsequent dispatches for B.
16. `we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs` — Add a deterministic named test asserting zero alerts after failures one and two, one after failure three, and no additional alerts on subsequent failures.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8163@c9126beecb53509efafd7a02e9a22e615038e767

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
