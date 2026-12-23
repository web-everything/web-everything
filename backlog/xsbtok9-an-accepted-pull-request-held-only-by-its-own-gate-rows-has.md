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

- [A1] **Executable** — `npx vitest run scripts/lib/__tests__/merge-gate-hold-class.test.mjs` has two new cases that fail before this item: a test-gaming hold plus a missing red-team check, once with `review:accepted` and `ready-to-merge`, once with no review label. Both must name an owner.
- [A2] Must: the merge gate stays red in both cases; this item never clears a hold.
- [A3] Must: if a check, a label or the head can't be read, the state stays as it is and is reported; nothing is started.

## Non-goals

- [N1] No change to the merge rules, to what counts as test-gaming, or to who may clear a hold.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — only check names and label names from fixed lists are compared; titles and comments are not read.
2. **Truncated reads** — an incomplete list of checks counts as unknown: no owner is named from it and nothing starts.
3. **Shared state files** — n/a: the classification is pure and writes no file.
4. **Fail closed** — an unknown hold or an unreadable check keeps the merge refused.
5. **Identity scoping** — the state is bound to repository, pull request number and exact head.
6. **State over time** — a new head or a changed label is classified again; an old classification is never reused.
7. **Who wrote it** — the red-team check counts only from the trusted check author, as the merge gate requires today.
