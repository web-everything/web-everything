---
bornAs: xgtiq3o
kind: story
size: 5
parent: "4075"
status: open
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/check-standards.mjs", "we:scripts/__tests__/check-standards-rules-content-lint.test.mjs"]
dateOpened: "2026-10-17"
tags: []
---

# Prevention — Add a card lint in check:standards that every 'must/cannot/refuses/replaces' sentence in Design h… (from web-everything/web-everything#5508 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:backlog/6194-fixer-treats-operator-decisions-scope-baseline-and-main-regr.md:24` — Add a card lint in check:standards that every 'must/cannot/refuses/replaces' sentence in Design has a named case in Acceptance or Test plan, or flag it at preparation time.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 2 → #5473, finding 3 → #5473.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#5508@4bb2347e184a62e660f0d5b7369c21838fc03ecf

## Acceptance

- [A1] Each Design sentence with must, cannot, refuses or replaces has a named case in Acceptance or Test plan, or is flagged at preparation. (from #6199)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case flagsDesignMustSentenceWithoutCase
- [A2] Each Design sentence with a bound or refusal guarantee (bound, refuse, never) is matched by a backticked test name in the Test plan. (from #6696)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case flagsNeverOrBoundSentenceWithoutBacktickedTest
- [A3] Each guarantee clause in Acceptance (include, separately, assert) resolves to a bracketed [A<n>] case name. (from #6226)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case flagsGuaranteeClauseWithoutCaseId
- [A4] In a prepared decision card, each cannot, never, refuses or fails-closed sentence (Done when and proposed guarantee) has a we:path::case reference in Done when. A Done-when guarantee may instead be listed under an explicit unmapped heading; a proposed-guarantee sentence may not. (from #7305)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case flagsDecisionGuaranteeWithoutCaseOrUnmappedEntry
- [A5] A Must for every input kind line needs a parameterised case in the Test plan for each guard it names. (from #5016)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case flagsInputKindMustWithoutParameterisedCasePerGuard
- [A6] A line stating a config default needs planned cases for the absent, blank, explicit-zero, malformed and override-present inputs that apply. (from #6483, #5668, #6639, #7207)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case flagsDefaultLineMissingSettingVariants
- [A7] A new validation rule needs both a named positive and a named negative case. (from #6639, #6677)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case flagsValidationRuleWithoutPositiveAndNegative
- [A8] A claim about automated workflow routing references the test that asserts it. (from #5761)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case flagsRoutingClaimWithoutTestReference

## Review points (no automatic check)

- Split from 5473 (sentence-triggered checks). Build after 5473; both edit the same files.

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
