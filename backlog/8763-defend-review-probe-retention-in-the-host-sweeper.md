---
bornAs: x8p7r4t
kind: story
size: 3
status: open
dateOpened: "2026-12-24"
tags: [prevention, testing]
---

# Defend foreign review probe retention in the host sweeper

Add a deterministic contract test to the actual host tmp-hygiene sweeper before claiming that foreign or unmarked review folders survive sweeping. This captures the outstanding correctness/COVERAGE and security/test-coverage prevention from web-everything/web-everything PR #7987, including the duplicate simplicity and codex-correctness card suggestions.

The writer in we:scripts/lib/judge-spawn.mjs records the repository in the attribution marker, but writer tests cannot prove deletion behavior. The PR checkout contains no reader that sweeps those markers. The separate we:scripts/conveyor/review-tmp-health.mjs sweeps other scratch prefixes and is not the PR-number sweeper; testing that unrelated implementation would not defend this contract. The host implementation and its test path are currently unidentified.

## Production artifact blocker

The checkout inventory on 2026-12-25 found the writer and its tests, plus we:scripts/lib/lane-borrowers.mjs, which discovers review folders but does not sweep them. Neither we:scripts/conveyor/tmp-sweep.mjs (the allowlist in we:scripts/lib/our-tmp-prefixes.mjs) nor we:scripts/conveyor/review-tmp-health.mjs (the prefixes in we:scripts/lib/review-scratch.mjs) handles `rev<PR>.*` folders. These are not substitutes for the missing consumer.

The production repository, source path, test path and runnable test command are all **unidentified**. This item remains open, and the retention guarantee remains unverified. The named cases below are planned requirements, not existing or passing tests. Before implementation, replace this blocker with the exact repository-qualified production paths and command; do not invent a test path or treat a writer-only test as consumer evidence.

## Acceptance

- [A1] **Executable** — Locate the production host sweeper, identify its repository and exact source and test paths, and record the command that runs its tests. Do not substitute a fake sweeper or mark this item complete without that artifact. Defending check: `completed sweeper-retention card identifies production artifacts` in the planned completion gate in A6.
- [A2] **Executable** — Add `sweeping retains foreign-repository probe folders` beside that implementation. Use a temporary root and an injected PR lookup: web-everything PR 7702 is closed, while folders named `rev7702.*` carry markers for plateau-app, frontierui and longshore. All foreign folders and their sentinel files must survive, with no web-everything lookup for those folders. Include a web-everything-owned folder with the same number as a positive deletion control after satisfying the normal age and holder checks.
- [A3] **Executable** — Add `sweeping retains probe folders without readable repository attribution`, covering absent, unreadable, malformed and repository-missing markers. Assert no PR lookup or deletion for every unknown identity. Keep unknown attribution fail closed for source, docs, config and build output alike.
- [A4] **Executable** — Add `production writer markers preserve repository ownership through the production sweeper` to the production test file identified by A1. Allocate folders by invoking the real `judgeSpawn` in we:scripts/lib/judge-spawn.mjs through the dependency fixture boundary used by we:scripts/lib/__tests__/judge-spawn-probe-dir.test.mjs; pass the resulting folders and marker bytes unchanged to the real sweeper entry point. Include the writer's attribution-write-failure path. Inject only external PR lookup, holder observation, clock and scratch root. Assert retention and zero lookup for every foreign or unknown identity, and actual deletion plus the expected repository-qualified lookup for an otherwise eligible local control. Name the sweeper source and defending tests in the allocation comment in we:scripts/lib/judge-spawn.mjs. Demonstrate that the regression fails when foreign or unknown markers are treated as web-everything-owned.
- [A5] **Executable** — Implement a `check:standards` backlog rule requiring every Executable acceptance item and every listed edge case to name a test case or explicitly say it has none. Planned defending cases in we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs: `backlog acceptance and edge cases require test mappings` and `backlog test mappings permit explicit no-test explanations`. Remove each kind of mapping separately in negative fixtures; do not accept a test name attached only to a different item. This captures the security/test-coverage prevention from PR #7987.
- [A6] **Executable** — Implement a deterministic completion check for this card. Planned defending cases in we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs: `completed sweeper-retention card identifies production artifacts`, `completed sweeper-retention card allocation comment matches production artifacts` and `open sweeper-retention card may record unidentified production artifacts`. A resolved card must name the production repository, source path, test path and runnable test command, with no unidentified placeholders, and must map A2–A4 to repository-qualified production test cases. The completion check must also read the allocation comment at `allocateProbeDir` in we:scripts/lib/judge-spawn.mjs and require it to name the same repository-qualified production source and test paths recorded in the card. Negative fixtures omit each artifact independently, reject a writer-only or substitute-sweeper mapping, and independently leave the comment stale, omit each path from it, or replace either path with a different one. The open card must remain valid while honestly recording the blocker. This captures the simplicity/COVERAGE prevention from PR #7987, including A4's allocation-comment requirement; filing this requirement does not implement the check.

## Non-goals

- Change holder detection, age limits, deletion activation, or collect foreign repositories' folders in this item.
- Reimplement the host sweeper inside the marker writer's tests.

## Edge cases this change must handle

All production case names in this list belong in the production test file still to be identified by A1.

1. **Untrusted text** — Invalid marker content and repository names are data; unknown ownership retains the folder. Planned test: `sweeping retains probe folders without readable repository attribution` (A3), including malformed JSON and non-string repository fields.
2. **Truncated reads** — An incomplete or unreadable marker retains the folder without a PR lookup. Planned test: `sweeping retains probe folders without readable repository attribution` (A3), including truncated JSON and an injected read failure independent of host file permissions.
3. **Shared state files** — Holder checks and marker changes during observation cannot authorize deletion from stale ownership evidence. Planned test: `sweeping rechecks ownership after holder observation`, changing an initially local marker to foreign, missing and malformed attribution before deletion; assert retention and no subsequent local lookup or deletion.
4. **Fail closed** — Missing or foreign attribution skips deletion, even with a colliding closed local PR. Planned tests: `sweeping retains foreign-repository probe folders` (A2) and `sweeping retains probe folders without readable repository attribution` (A3).
5. **Identity scoping** — Only an exact web-everything repository identity permits a web-everything PR lookup. Planned test: `sweeping requires exact local repository ownership`, including case variants, whitespace, non-string values and all three foreign slugs, with an exact local deletion control.
6. **State over time** — Repeated sweeps retain foreign and unmarked folders; expired eligible local folders remain a positive control. Planned test: `repeated sweeps retain foreign and unattributed probes while deleting eligible local probes`, advancing the injected clock past the age threshold and repeating the retention, sentinel and lookup assertions.
7. **Who wrote it** — Consume the real writer's marker schema; attribution does not replace existing holder and deletion gates. Planned test: `production writer markers preserve repository ownership through the production sweeper` (A4), with local busy, young and deletion-disabled controls as well as an eligible local deletion.

Prevention key: review-prevention:web-everything/web-everything#7987:foreign-probe-retention
