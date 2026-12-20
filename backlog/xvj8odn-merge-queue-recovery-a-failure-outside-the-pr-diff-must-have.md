---
kind: story
size: 5
status: open
scope: ["we:scripts/conveyor/mq-failure-intake.mjs", "we:scripts/lib/mq-failure-evidence.mjs", "we:scripts/lib/drain-queue-safety.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Merge-queue recovery: a failure outside the PR diff must have an exit that needs no code change

PR 7880 was routed to a fix agent although its sole failing test (we:scripts/lib/__tests__/daemon-host-owner-cache.test.mjs) is outside the diff and had passed on the PR head CI. we:scripts/conveyor/mq-failure-intake.mjs picks refresh only for complete evidence; this evidence was complete=false, failureProven=true (cause not established). The drain had declined the flake retry ('non-infrastructure failed check(s); main was not red'), and origin/main had nothing new to merge, so the fix agent had no sanctioned way to unstick the held head. Find why the evidence was incomplete and why the flaky-test retry did not apply, then route this case to a retry rather than a fixer.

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
