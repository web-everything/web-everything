---
bornAs: xqr2gv7
kind: story
status: open
size: 5
dateOpened: "2026-12-24"
tags: [testing, ci, prevention]
---

# A tracked test file that no suite runs fails the build

PR #7975's security/guard-weakened review requests two prevention guards: reject tracked tests that no configured suite discovers, and flag renames that take a test out of all suites. Both requirements are filed here; neither is implemented by the removal-entry exception.

## Reproduction and implementation starting points

A timed test can be renamed outside suite discovery and its old path recorded in `we:scripts/ci/removed-tests.json` with `replacedBy: null`. The old path is absent, so the removal checks accept it. The review observed missed renames to `.spec.mjs`, moves into `off/`, and removal of the `.test` suffix inside `__tests__/`.

Start from the discovery helpers in `we:scripts/ci/shard-assign.mjs` and freshness tests in `we:scripts/ci/__tests__/shard-assign.test.mjs`. The configured suite entry points include `we:vitest.config.ts`, `we:vitest.integration.config.ts`, `we:vitest.soak.config.ts`, and `we:playwright.config.ts`; inventory their imported configuration and additional browser projects too. The scanner is `we:scripts/lib/pr-merge-gate.mjs`, its tests are `we:scripts/__tests__/pr-merge-gate.test.mjs`, and its production caller is `we:scripts/merge-ai-prs.mjs`. The current scanner already flags renames from a test-named path to a non-test-named path; extend that protection using actual suite membership, since both paths can still look like tests.

## Acceptance

- [A1] **Executable** — Add a deterministic blocking gate that lists tracked test-named files and compares them with the union of actual configured suite discovery (unit, integration, soak, browser). Fail with the undiscovered paths when any tracked candidate belongs to none. Read the configured suites rather than duplicating their include/exclude patterns. Cover `.test.*`, `.spec.*`, and files inside `__tests__/`, including a file whose test suffix was removed.
- [A2] **Executable** — Make `scanTestTampering` flag a rename whose old path was in a blocking suite and whose new path is in none. Compare discovery membership at the base and head, including rename-only diffs without hunks. A removal reason or `replacedBy: null` must not suppress the finding. Keep the existing human-review hold wiring.
- [A3] **Executable** — Add named negative tests for `.test.mjs` to `.spec.mjs`, a move into `off/`, and removal of the `.test` suffix inside `__tests__/`. Start from a discovered timed test and include its old-path removal entry with `replacedBy: null`; the discovery gate must fail and the rename scan must flag each stranded test. Also test a discovered rename and files discovered only by integration, soak, or browser suites so legitimate coverage remains accepted.
- [A4] **Executable** — Exercise the real blocking-gate and merge-gate call paths with fixtures, not just isolated membership helpers. Discovery errors, unreadable configuration, incomplete inventories, or exceeded bounds must fail closed with an actionable diagnostic; they must never become an empty inventory that passes.

## Non-goals

- [N1] Proving from a removal reason that the tested production code is gone, or changing the timing inventory's bot-only ownership.
- [N2] Implementing the unrelated net-diff and landing fixes in card #8614. Its item 17 overlaps suffix-dropping renames; coordinate that overlap while retaining the suite-membership and all-suite discovery requirements here.

## Edge cases this change must handle

1. **Untrusted text** — Treat tracked paths and Git rename metadata as data, including spaces, quoting, Unicode, and case-only renames; use structured arguments and NUL-delimited path lists.
2. **Truncated reads** — Fail on incomplete tracked-file or discovery results. Bound discovery time and output, and report the failed suite and how to retry rather than accepting partial results.
3. **Shared state files** — n/a: derive membership from the immutable base and head trees; do not add an author-editable exemption list.
4. **Fail closed** — A failing suite discovery or missing base/head evidence refuses the check even when another suite succeeds.
5. **Identity scoping** — Bind old-path membership to the reviewed base and new-path membership to the exact candidate head, including their respective configuration.
6. **State over time** — Cover configuration-only exclusion of a tracked test as well as rename-only changes. Existing undiscovered files must be surfaced explicitly rather than silently grandfathered.
7. **Who wrote it** — A PR author controls paths, suite configuration, and removal reasons; none of those claims alone establishes that a test still runs.
