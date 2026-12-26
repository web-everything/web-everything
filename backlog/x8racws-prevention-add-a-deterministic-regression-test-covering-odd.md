---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/diagnostics/capture.ts", "we:src/plateau/data/live.ts", "we:src/plateau/data/sign-in.ts", "we:src/diagnostics/__tests__/capture.test.mjs", "we:src/plateau/data/__tests__/live.test.mjs", "we:src/plateau/data/__tests__/sign-in.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic regression test covering odd and even backslash runs, asserting that query values dis… (from plateauapp/plateau-app#352 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/diagnostics/capture.ts:27` — Add a deterministic regression test covering odd and even backslash runs, asserting that query values disappear while subsequent fields remain.
2. `we:src/plateau/data/live.ts:401` — Add a test to we:signed-out-next.test.ts: a kept page that is loading itself, a back step, a gate answer and no earlier noteEnded(); expect the figures gone and the end noted. More widely, run each back-step test for both sources of the end: another tab's note and the site's own refusal.
3. `we:src/plateau/data/sign-in.ts:104` — Add a test that uses the existing `overRequests` helper to store a new `end:` mark during the clean-up, then expects endNoted() to stay true after siteAnswered.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#352@66209f3f2f8122b66b1f349cf0a3c8f2b0490802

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
