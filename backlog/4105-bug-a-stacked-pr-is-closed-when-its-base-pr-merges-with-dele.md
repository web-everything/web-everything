---
bornAs: xrderc3
kind: task
parent: "4097"
status: open
scope: ["we:scripts/lib/pr-merge-gate.mjs", "we:scripts/merge-ai-prs.mjs"]
dateOpened: "2026-09-24"
tags: []
---

# Bug: a stacked PR is closed when its base PR merges with --delete-branch

Incident I-03 (2026-09-24): merging a PR with --delete-branch deleted its branch through the refs API, and GitHub then CLOSED PRs based on it instead of retargeting. Acceptance requires retargeting dependents before deletion, or keeping the branch while dependents remain open. See we:reports/2026-09-24-daemon-scenario-simulator.md.

## Done when

1. **Executable acceptance still owed** — name a caller-level regression case using simulated close-on-base-delete behavior, asserting retargeting precedes deletion and dependents remain open, including when retargeting fails. Record its repository-qualified file and command before resolution.
2. **Existing partial evidence** — `npm run test:unit -- we:scripts/__tests__/pr-merge-gate.test.mjs we:scripts/__tests__/merge-ai-prs-merge-trace-post-confirm.test.mjs` (strip the `we:` prefixes when running from WE):
   - we:scripts/__tests__/pr-merge-gate.test.mjs:507, "retargets every PR the listing names, onto the default branch, BEFORE any merge/delete happens": asserts both dependent PR numbers are returned as retargeted and that the calls are the listing followed by each `pr edit --base main`.
   - we:scripts/__tests__/pr-merge-gate.test.mjs:75, "preserves the branch when one retarget failed": asserts the isolated `decideDeleteBranch` helper returns false when one dependent failed retargeting; it does not prove the merge caller uses that result.
   - we:scripts/__tests__/merge-ai-prs-merge-trace-post-confirm.test.mjs:162, "onFailed posts the reason comment, and the whole retarget block (comment included) runs BEFORE the merge write": checks source wiring places retargeting before the land write lock and in the green-event shortcut's `beforeEnqueue` hook. This is a source-order assertion, not a live GitHub probe.

## Coverage review 2026-12-24 — resolution withheld

The cited helper and source-order cases do not establish dependent-PR preservation through the merge caller. In we:scripts/merge-ai-prs.mjs:5413 the retarget result is not captured, and the failure callback at we:scripts/merge-ai-prs.mjs:5416 warns that dependents may be closed by deletion. Keep this card open until the caller-level acceptance above is demonstrated; no live GitHub preservation probe was run during this text-only review.

Resolution-evidence prevention: #xrslgat.
