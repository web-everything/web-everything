---
kind: story
size: 3
status: open
dateOpened: "2026-12-24"
tags: [prevention, testing]
---

# Defend foreign review probe retention in the host sweeper

Add a deterministic contract test to the actual host tmp-hygiene sweeper before claiming that foreign or unmarked review folders survive sweeping. This captures the outstanding correctness/COVERAGE and security/test-coverage prevention from web-everything/web-everything PR #7987, including the duplicate simplicity and codex-correctness card suggestions.

The writer in we:scripts/lib/judge-spawn.mjs records the repository in the attribution marker, but writer tests cannot prove deletion behavior. The PR checkout contains no reader that sweeps those markers. The separate we:scripts/conveyor/review-tmp-health.mjs sweeps other scratch prefixes and is not the PR-number sweeper; testing that unrelated implementation would not defend this contract. The host implementation and its test path are currently unidentified.

## Acceptance

- [A1] **Executable** — Locate the production host sweeper, identify its repository and exact source and test paths, and record the command that runs its tests. Do not substitute a fake sweeper or mark this item complete without that artifact.
- [A2] **Executable** — Add `sweeping retains foreign-repository probe folders` beside that implementation. Use a temporary root and an injected PR lookup: web-everything PR 7702 is closed, while folders named `rev7702.*` carry markers for plateau-app, frontierui and longshore. All foreign folders and their sentinel files must survive, with no web-everything lookup for those folders. Include a web-everything-owned folder with the same number as a positive deletion control after satisfying the normal age and holder checks.
- [A3] **Executable** — Add `sweeping retains probe folders without readable repository attribution`, covering absent, unreadable, malformed and repository-missing markers. Assert no PR lookup or deletion for every unknown identity. Keep unknown attribution fail closed for source, docs, config and build output alike.
- [A4] **Executable** — Exercise the production writer's markers from we:scripts/lib/__tests__/judge-spawn-probe-dir.test.mjs against the actual sweeper through an injectable fixture boundary. Name the sweeper source and defending tests in the allocation comment in we:scripts/lib/judge-spawn.mjs. Demonstrate that the regression fails when foreign or unknown markers are treated as web-everything-owned.

## Non-goals

- Change holder detection, age limits, deletion activation, or collect foreign repositories' folders in this item.
- Reimplement the host sweeper inside the marker writer's tests.

## Edge cases this change must handle

1. **Untrusted text** — Invalid marker content and repository names are data; unknown ownership retains the folder.
2. **Truncated reads** — An incomplete or unreadable marker retains the folder without a PR lookup.
3. **Shared state files** — Holder checks and marker changes during observation cannot authorize deletion from stale ownership evidence.
4. **Fail closed** — Missing or foreign attribution skips deletion, even with a colliding closed local PR.
5. **Identity scoping** — Only an exact web-everything repository identity permits a web-everything PR lookup.
6. **State over time** — Repeated sweeps retain foreign and unmarked folders; expired eligible local folders remain a positive control.
7. **Who wrote it** — Consume the real writer's marker schema; attribution does not replace existing holder and deletion gates.

Prevention key: review-prevention:web-everything/web-everything#7987:foreign-probe-retention
