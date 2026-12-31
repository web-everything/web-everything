---
kind: story
status: open
size: 5
dateOpened: "2026-12-31"
scope: ["we:scripts/merge-gate-check.mjs", "we:scripts/lib/red-team-result-counts.mjs", "we:scripts/lib/rebase-verdict-carry.mjs", "we:scripts/lib/red-team-check-run.mjs", "we:scripts/lib/drain-red-team-evidence.mjs", "we:scripts/lib/__tests__/merge-gate-ci.test.mjs"]
tags: [review-prevention]
---

# Preserve recorded break IDs outside the thread before enabling red-team queue holds

PR #8266's security/guard-gap prevention is required before `mergeGate.redTeamInQueue` or `MERGE_GATE_RED_TEAM_IN_QUEUE` moves from `count` to `hold`. Store each recorded break's comment ID with its repository, PR, and exact head in durable GitHub evidence, such as a head-bound commit status or check run. A later clean result must never erase this record.

The immediate repair in we:scripts/lib/red-team-result-counts.mjs refuses ambiguous edited comments from trusted accounts, in the gate and both carry paths. This is deliberately conservative: the current text cannot prove that an edited comment belonged to another head or was unrelated. It cannot detect comments already deleted from the thread. Durable records must cover deletion and allow exact head scoping without trusting replacement text.

## Acceptance

- [A1] **Executable** — Run the unit-test command on we:scripts/lib/__tests__/merge-gate-ci.test.mjs with named cases `a break edited so it names no result still holds`, `a deleted recorded break still holds`, and `a break edited to name another head still holds`. Exercise the actual evidence reader and gate evaluator with an earlier break record followed by a clean result.
- [A2] **Executable** — Persist break IDs before publishing completion. Readers refuse a missing recorded ID, changed/unparseable body, missing or incomplete durable evidence, or unreadable evidence; none is the retryable no-result reason. Concurrent publishers and interrupted writes cannot overwrite a prior break with a clean result.
- [A3] **Executable** — An authenticated unedited disposition or a new head releases only the matching repository/PR/head record. Edited rulings, cards and clearances release nothing. Unrelated edits proven by durable evidence do not hold a new head. Test wrong authors, repositories, PRs and heads.
- [A4] **Review** — Keep the repository setting and rollout variable on `count` until these guarantees and the named gate tests are reviewed. The gate reports a hold requiring operator inspection when evidence is unavailable or exceeds its read bound.

## Non-goals

- [N1] Enabling `hold` or changing the human review ceremony.

## Edge cases this change must handle

1. **Untrusted text** — Comment bodies and IDs are data; authenticate the durable writer by account number and type.
2. **Truncated reads** — Complete thread and durable-record reads are required; bound exhaustion holds for inspection.
3. **Shared state files** — Use durable GitHub evidence across hosts; never rely on one worker's local file.
4. **Fail closed** — Missing, unreadable or malformed evidence holds and cannot earn same-head retry clearance.
5. **Identity scoping** — Bind records to repository, PR, head, comment ID and trusted writer.
6. **State over time** — Preserve every break across clean reruns, edits, deletion, concurrent writers and interrupted publication.
7. **Who wrote it** — Only authenticated trusted writers record breaks or release them; source text alone grants no authority.
