---
bornAs: xt6h9k4
kind: task
status: open
dateOpened: "2026-11-29"
tags: [conveyor, security]
---

# Redact attempt-ledger errors before publishing escalation comments

PR #7601's 2026-11-29 security information-disclosure finding reports that we:scripts/conveyor/orphan-fix-round.mjs publishes raw ledger error messages, exposing local paths or JSON bytes. Preserve diagnostics locally while publishing only a safe error code or generic failure category.

## Acceptance

- Inject EACCES, ENOSPC, write and parse errors containing home paths, absolute paths and control characters; the published comment contains none of those values, while local logging retains useful diagnostics.
- Centralize GitHub-comment sanitization or add an enforced shared gate for home paths, absolute paths and control characters. Validate error codes before including them in public output.
- Add a named regression in we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs asserting the complete posted comment body, not only its decision.
