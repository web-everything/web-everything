---
bornAs: xr7f2b3
kind: story
size: 3
status: open
scope: ["we:docs/agent/reviewer-expectations.md", "we:scripts/lib/drain-red-team-evidence.mjs", "we:scripts/lib/__tests__/"]
dateOpened: "2026-11-29"
tags: [prevention]
---

# Require a release path for every new permanent review hold

Prevention owed by PR #7629's 2026-11-29 review, correctness finding 2. Treating any partial juror answer as hard removed the existing comment-settlement escape. The repair restores settlement; add a reusable review lens/check rule so future permanent classifications cannot silently deadlock.

## Acceptance

- Every newly introduced `hard` classification or kept-forever reason names its release path in code or a test.
- Require either a deterministic held-to-released test or an explicit operator-alert test naming the repair/cancellation action.
- Test a rejected classification without a release path and accepted classifications with automatic recovery and operator recovery. Unreadable evidence remains held and reports how to repair it.

## Non-goals

- Do not weaken final verdict, live-writer, suspension, or open-effect holds.
