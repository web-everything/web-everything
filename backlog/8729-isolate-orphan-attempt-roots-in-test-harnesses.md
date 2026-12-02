---
bornAs: xv3d8j5
kind: task
status: open
dateOpened: "2026-11-29"
tags: [conveyor, testing]
---

# Enforce scratch coordination roots in orphan test and replay harnesses

PR #7601's 2026-11-29 security coverage finding identifies no named check for acceptance S2.3: unit tests, soak scenarios and replay must never write the operator's real coordination root. Some callers currently pass env:{} without attemptRoot and avoid writes only because they do not reach redispatch.

## Acceptance

- Audit callers of runOrphanFixRoundPass in we:scripts/conveyor/__tests__/ and we:scripts/conveyor/soak/breaks/.
- Set WE_COORDINATION_ROOT to a private scratch directory in harnesses, or refuse a default attemptRoot under test when that variable is missing. Handle explicitly passed env:{} as well as process environment defaults.
- A named test reaches redispatch without an explicit attemptRoot and proves every ledger write stays in scratch, or that the call refuses before writing.
- Keep an automated negative test that detects restoration of the real-root fallback in a test or replay context.
