---
bornAs: xr8p5n3
kind: task
status: open
dateOpened: "2026-11-29"
tags: [conveyor, testing]
---

# Pin orphan ledger bounds, history and holder identity guarantees

Prevention owed by PR #7601's 2026-11-29 correctness and security coverage findings, including both advisory card suggestions. Existing tests can stay green after removing ledger bounds, history reconciliation or holder identity predicates. Add named acceptance cases in we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs for the guarantees in we:scripts/conveyor/orphan-fix-round.mjs.

## Acceptance

- A valid ledger padded beyond 64 KiB must hold; injected attemptFs.readSync records total requested bytes at most 65537. The test must detect both removal of the size rejection and enlargement of the read buffer.
- A valid version-1 ledger with an incorrect resource must hold independently of every other schema field.
- One trusted post-verdict marker and an empty ledger, with all marker posts failing, permit exactly one additional launch before escalation. Include an untrusted marker and a pre-verdict marker that must not count. Independently pin both sides of max(ledger, trusted historical markers).
- Foreign host, foreign PID namespace, missing identity stamp, and mismatched owner/path each escalate with zero launches even with alive:true. Pin runnerStart and runnerArgv requirements independently and retain a matching live-holder busy control.
- Mutation checks demonstrate each named case detects removal of the corresponding predicate. Each ledger rule in future preps maps to a named acceptance case.
