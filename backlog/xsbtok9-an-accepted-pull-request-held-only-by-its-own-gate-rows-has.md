---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/merge-gate-hold-class.mjs", "we:scripts/lib/__tests__/merge-gate-hold-class.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# An accepted pull request held only by its own gate rows has an owner

HELD-PR-HAS-AN-OWNER, the follow-up of PR #7934. A pull request held by test-gaming plus a missing or pending red-team check, with no open review label (review:accepted with ready-to-merge, or no review label at all), got a CI repair that could not clear the hold. Since #7934 it gets nothing: we:scripts/lib/merge-gate-hold-class.mjs:260 classes it as review work and the review daemon refuses it as review-hold. The merge stays refused, but nobody works on it. Give this state an owner, start the missing red team or name the person who has to act, and test both label states.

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
