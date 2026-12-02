---
bornAs: x0ccibf
kind: story
size: 3
status: open
scope: ["we:scripts/lib/drain-mq-flake-rerun.mjs", "we:scripts/lib/__tests__/drain-mq-flake-rerun.test.mjs"]
dateOpened: "2026-12-01"
tags: []
related: ["4171"]
---

# MQ-RERUN-ONE-PER-RUN: drain flake rerun must rerun the run's failed jobs once, not per-job (aggregator first strands the shard)

PR #7754 queue run 46803873744: we:scripts/lib/drain-mq-flake-rerun.mjs:119-124 POSTed jobs/<daemon-soak>/rerun first; GitHub reran only the aggregator and copied shard 5's failure; the shard POST was refused (:131). Then :87 counts the copy and the aggregator rerun as a second failure, so the head is held forever. Fix: one runs/<run>/rerun-failed-jobs per run; ignore copied jobs in inspectMqReruns. Prove live on #7754.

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

## Duplicate admission

same recovery family, different path

backlog 4171 covers hung in_progress CI runs (we:ci.yml timeouts, main-red-recovery); this card fixes the drain's per-job mq rerun order in we:scripts/lib/drain-mq-flake-rerun.mjs:119-124 and the :87 history count, a different file and failure (aggregator rerun first strands the shard). Live proof: #7754.
