---
bornAs: x35iqg8
kind: story
size: 5
parent: "4075"
status: open
scope: ["we:scripts/lib/card-dedupe.mjs", "we:scripts/operations/land-prevention-card.mjs", "we:scripts/lib/approval-prevention-notice.mjs", "we:scripts/lib/__tests__/card-dedupe.test.mjs", "we:scripts/operations/__tests__/land-prevention-card.test.mjs", "we:scripts/__tests__/review-set-label.approval-prevention-filing.test.mjs"]
dateOpened: "2026-10-14"
tags: []
---

# Prevention — Have the filer consume structured existing-card references and gate story creation on at least on… (from web-everything/web-everything#5353 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/6142-prevention-backlog-prevention-cards-5605-and-5360-already-co.md:14` — Have the filer consume structured existing-card references and gate story creation on at least one unresolved, unmatched obligation; add a regression test asserting that an all-already-tracked verdict creates zero new cards.
2. `we:backlog/6142-prevention-backlog-prevention-cards-5605-and-5360-already-co.md:14` — Require structured existing-card references when filing prevention debt, and add a deterministic filer test asserting that already-tracked findings update those cards without creating another open story.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#5353@013fe88b2eae7769fb113857b9328dafc96da1db

## Acceptance

- [A1] A finding already tracked on an open card records provenance there and creates no card; an untracked finding creates one; a retry creates none. (from #6322, #6605)
  Test: we:scripts/__tests__/review-set-label.approval-prevention-filing.test.mjs, case alreadyTrackedCreatesNoCard
- [A2] The filer consumes structured existing-card references and creates a card only when at least one obligation is open and unmatched. (from #6322)
  Test: we:scripts/operations/__tests__/land-prevention-card.test.mjs, case consumesStructuredCardReference
- [A3] Findings with the same file and symbol are grouped and only the strictest alternative is kept. (from #5970)
  Test: we:scripts/lib/__tests__/card-dedupe.test.mjs, case groupsSameFileAndSymbolKeepingStrictest
- [A4] Owed-guard file, line and text are fuzzy-matched against open cards with the same parent and scope, and duplicates inside one verdict are removed. (from #6010)
  Test: we:scripts/lib/__tests__/card-dedupe.test.mjs, case dedupesWithinVerdictAndAgainstSiblingCards
- [A5] Matching compares the guard class, rule subject or intent, not title wording alone, above a similarity threshold. (from #6738, #6852, #6853)
  Test: we:scripts/lib/__tests__/card-dedupe.test.mjs, case matchesByRuleSubjectNotTitle
- [A6] A match is used only when the guard target file or rule name is in the card scope or Acceptance; otherwise a new card is filed. (from #6747)
  Test: we:scripts/lib/__tests__/card-dedupe.test.mjs, case doesNotDedupeOntoNonMatchingCard
- [A7] A tracked guard has a stable identifier and a second open prevention card for it is refused. (from #6798)
  Test: we:scripts/lib/__tests__/card-dedupe.test.mjs, case refusesSecondCardForSameGuardId
- [A8] A new prevention card that overlaps an open one beyond the threshold is flagged or folded into one canonical card. (from #6379)
  Test: we:scripts/lib/__tests__/card-dedupe.test.mjs, case foldsOverlappingPreventionCard
- [A9] Sibling guards of one class are merged. (from #6850)
  Test: we:scripts/lib/__tests__/card-dedupe.test.mjs, case mergesSameClassSiblings

## Review points (no automatic check)

- Much of this exists in we:scripts/lib/card-dedupe.mjs (file, class and claim similarity). The builder starts there and closes only the gaps.
- 6853 alternative: a person confirms a match before the raised-by line is written.

## Non-goals

- [N1] No rewrite of closed or resolved cards.

## Edge cases this change must handle

1. **Untrusted text** — card and finding text is parsed only, never executed.
2. **Truncated reads** — a card that cannot be read in full is reported, not passed.
3. **Shared state files** — card writes are staged with the filing change and a retry adds nothing.
4. **Fail closed** — a parse error is an error, never a pass.
5. **Identity scoping** — a tracked line matches repository, PR number and finding.
6. **State over time** — the target card is re-read before the claim is written.
7. **Who wrote it** — the same rule applies to every author.
