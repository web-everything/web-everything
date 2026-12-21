---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-seat-pool.mjs", "we:scripts/operations/__tests__/review-seat-pool.test.mjs", "we:scripts/lib/__tests__/review-seat-pool.test.mjs"]
dateOpened: "2026-12-21"
tags: []
---

# Prevention — Add the named deterministic transition test to the existing test suite so caching a free pre-lock… (from web-everything/web-everything#7895 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-seat-pool.mjs:192` — Add the named deterministic transition test to the existing test suite so caching a free pre-lock result fails automatically.
2. `we:scripts/lib/review-seat-pool.mjs:192` — Add the deterministic free-then-busy reclaim test to the regular test gate and verify that removing the post-lock probe makes that named test fail.
3. `we:scripts/lib/review-seat-pool.mjs:192` — Add a named test: a dead-owner expired lock on slot-1, runLsof answering {status:1} on call 1 and busy (an `n<slot>/sub` line) on call 2. Expect slot-2, slot-1 byte-identical and exactly 2 calls. More broadly, a review lens that maps each guarantee comment to a test.
4. `we:scripts/lib/review-seat-pool.mjs:51` — Before probing, treat a slot whose lstat shows a non-directory or link as 'quarantine' rather than 'unknown'. Add a test with an ELOOP slot that expects a `.bad` marker and reuse of the healthy slots. A review lens on changed throw/return contracts of shared helpers (here slotBusy) and all their callers.
5. `we:scripts/lib/review-seat-pool.mjs:166` — Check the blind/keep condition before fetching when known.length >= keep (or at least delete refs/seat/<rev> on the refusal path), and let prune drop slots that have been unprobeable for longer than maxIdleMs only after validateSlot. Add a test that counts store refs across repeated refusals at keep.
6. `we:scripts/operations/__tests__/review-seat-pool.test.mjs:186` — When a behavioural contract changes, search for its old phrasing ('disables pooling') across code and tests. A review lens; this cannot reasonably be made a gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7895@0818dcf05bbd3e8a29cd6ea0ca7b32e1160c8bb1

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
