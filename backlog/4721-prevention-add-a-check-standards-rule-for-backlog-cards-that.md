---
bornAs: x4nt5qq
kind: story
size: 5
parent: "4075"
status: open
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/check-standards.mjs", "we:scripts/check-backlog-item.mjs", "we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs"]
dateOpened: "2026-10-01"
tags: []
---

# Prevention — Add a check:standards rule for backlog cards that every non-test scope entry has a corresponding test e… (from chalbert/web-everything#3316 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/4466-file-the-prevention-guard-s-owed-by-chalbert-web-everything.md:7` — Add a check:standards rule for backlog cards that every non-test scope entry has a corresponding test entry, and every scope entry appears in the Design/MVP prose. Both directions would flag this stale glob.

Idempotency key (do not edit): approval-prevention-key:chalbert/web-everything#3316@dbeb0c0f80eabde9f0068aa566e85531285acb9a

## Acceptance

- [A1] Each non-test scope entry has a matching test entry in scope. (from #4721)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case flagsSourceScopeWithoutTest
- [A2] Each scope entry appears in the Design or MVP prose. (from #4721)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case flagsScopeEntryAbsentFromDesign
- [A3] A card whose title names an existing test file lists that file in scope. (from #4763)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case flagsTitleTestFileMissingFromScope
- [A4] Each page route named in a card body maps to a path in scope. (from #5378)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case flagsBodyRouteWithoutScopePath
- [A5] A prevention card whose scope lists only we:backlog/ paths is refused. (from #6319)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case failsPreventionCardWithBacklogOnlyScope

## Review points (no automatic check)

- 6862: the number of test files named in the estimate matches the test entries in scope (source: low value, not worth a gate).
- The 6319 rule needs an exception or note for cards whose real target is card text only. Extend scopeMissingTestFile in we:scripts/check-standards-rules.mjs rather than adding a second rule.

## Non-goals

- [N1] No rewrite of closed or resolved cards.

## Edge cases this change must handle

1. **Untrusted text** — card and finding text is parsed only, never executed.
2. **Truncated reads** — a card that cannot be read in full is reported, not passed.
3. **Shared state files** — n/a: the check only reads card files.
4. **Fail closed** — a parse error is an error, never a pass.
5. **Identity scoping** — n/a: the check does not depend on who runs it.
6. **State over time** — n/a: the check reads the current files.
7. **Who wrote it** — the same rule applies to every author.
