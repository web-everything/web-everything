---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/2721-s1b-fleet-scan-frame-shell-header-read-only-feature-epic-shi.md", "we:backlog/2723-s8-fleet-bottleneck-banner-derived-single-source-multi-all-b.md", "we:backlog/8764-compare-the-five-design-system-flavours-with-the-real-system.md", "we:backlog/xhkm4rk-merge-scan-count-every-way-of-writing-a-test-case-when-one-i.md"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add planned cases in plateau-app:src/feature-tracker/read-model.test.ts named nestedEpicRowsHaveP… (from web-everything/web-everything#8053 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/2721-s1b-fleet-scan-frame-shell-header-read-only-feature-epic-shi.md:97` — Add planned cases in plateau-app:src/feature-tracker/read-model.test.ts named nestedEpicRowsHaveParentsAndUniqueTotals, nonEpicItemsUseFallbackGroup, and markedFeaturesUseNearestAncestor; require behavioral card amendments to include named tests and observable assertions.
2. `we:backlog/2723-s8-fleet-bottleneck-banner-derived-single-source-multi-all-b.md:365` — Plan plateau-app:src/feature-tracker/dag.test.ts::countsDistinctOpenTransitiveDependents and ::namesCyclesWithoutRankingThem, plus plateau-app:src/feature-tracker/banner.test.ts::usesDistinctBlockedItemsAtQuarterThreshold, asserting exact counts, excluded closed items, cycle labels, and banner visibility immediately below and at 25%.
3. `we:backlog/8764-compare-the-five-design-system-flavours-with-the-real-system.md:38` — Plan we:scripts/__tests__/parity-conformance.test.mjs::defaultInvocationComparesAllFiveFlavours and ::unavailableComparisonFails, asserting the exact five flavour identifiers with no selection arguments and a nonzero exit when comparison cannot execute.
4. `we:backlog/xhkm4rk-merge-scan-count-every-way-of-writing-a-test-case-when-one-i.md:16` — In we:scripts/__tests__/pr-merge-gate.test.mjs, plan named cases holdsEachRecordedDeletionForm, ignoresCommentOnlyMentions, holdsTruncatedDiff, holdsUnjudgeableTestShape, treatsDiffAsData, and appliesSameRuleForEveryAuthor, with explicit hold/no-hold or no-execution assertions; require every executable acceptance identifier to map to a named case.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8053@00230769fb7b6c341414c406f6fc1f5d8c72c604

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
