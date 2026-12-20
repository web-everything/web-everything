---
bornAs: xvj8odn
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

- [A1] **Executable** — a fixture built from run 50654682532 (one failed test outside the diff, two derived
  aggregate jobs) run through `npm run test:unit` for the recovery and drain suites ends in one bounded retry of
  the same head and no fix dispatch; today it dispatches a fixer and holds the head.
- [A2] **Must refuse** — unreadable or incomplete evidence that cannot name every failing test, or a failing test
  inside the diff, never authorizes a retry. Docs, config and data files in the diff count as in-diff.

## Non-goals

- [N1] No unbounded retry and no change to review labels.

## Edge cases this change must handle

1. **Untrusted text** — job logs and test names are data; parsed, never executed or interpolated into a shell.
2. **Truncated reads** — a capped or partial log or page holds the head and names the operator fallback.
3. **Shared state files** — reuse the merge-queue failure ledger; one retry claim per head.
4. **Fail closed** — unknown evidence keeps today's hold.
5. **Identity scoping** — evidence is bound to repo, PR, head and run.
6. **State over time** — a moved head or stale main CI voids the retry decision.
7. **Who wrote it** — only authenticated route markers are honoured.
