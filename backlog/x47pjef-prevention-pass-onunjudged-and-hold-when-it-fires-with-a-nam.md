---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/direct-merge-red-team.mjs", "we:scripts/lib/protected-path-floor.mjs", "we:scripts/lib/__tests__/direct-merge-red-team.test.mjs", "we:scripts/lib/__tests__/protected-path-floor.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Pass onUnjudged and hold when it fires, with a named test that makes the disposition reader throw… (from web-everything/web-everything#8357 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/direct-merge-red-team.mjs:101` — Pass `onUnjudged` and hold when it fires, with a named test that makes the disposition reader throw under source check-run. As a lasting guard, a check:standards rule that every production caller of `redTeamEnqueueHold` passes `onUnjudged`, or that the function returns a typed code instead of text.
2. `we:scripts/lib/direct-merge-red-team.mjs:79` — In `readKind`, return kind B when `facts.head` is not a 40-character sha, with a test for a record without a head.
3. `we:scripts/lib/direct-merge-red-team.mjs:69` — In the final refresh, treat a kind-B label on a request that was let through as kind A as a hold until the next pass, with a named test that adds the label on the second read.
4. `we:scripts/lib/protected-path-floor.mjs:29` — A check:standards rule or test that every gate module imported by we:merge-ai-prs.mjs for its merge decision is on REVIEW_AUTH_FLOOR and in critical-work.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8357@ac5638f938ed2443ce13d81d98f6861eafef8581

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
