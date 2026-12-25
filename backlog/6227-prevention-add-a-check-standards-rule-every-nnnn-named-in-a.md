---
bornAs: xl3iwue
kind: story
size: 5
parent: "4075"
status: open
scope: ["we:scripts/operations/land-prevention-card.mjs", "we:scripts/lib/card-dedupe.mjs", "we:scripts/lib/raised-by.cjs", "we:scripts/lib/approval-prevention-notice.mjs", "we:scripts/operations/__tests__/land-prevention-card.test.mjs", "we:scripts/lib/__tests__/card-dedupe.test.mjs", "we:scripts/lib/__tests__/raised-by.test.mjs"]
dateOpened: "2026-10-17"
tags: []
---

# Prevention — Add a check:standards rule: every #NNNN named in a card's "Already tracked on open cards" line mu… (from web-everything/web-everything#5532 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:backlog/6245-prevention-require-structured-guarantee-to-test-mappings-thr.md:15` — Add a check:standards rule: every `#NNNN` named in a card's "Already tracked on open cards" line must resolve to a backlog card that contains an "Also raised by" line citing the same source PR and finding. Alternatively, make the filer verify the write before it emits the claim.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 2 → #5659, finding 3 → #5473.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#5532@c5f746595f921c676b681369427f321dd6c40451

## Also raised by

- Also raised by web-everything/web-everything#5554 (finding 1: `we:backlog/6279-prevention-a-card-lint-requirement-that-a-card-widening-a-pe.md:17` — Add a check:standards rule: when a backlog card says 'Already tracked on open cards … → #N ', the referenced card must contain a line with this card's idempotency-key PR number. Failing that, make the filer assert every dedupe target was appended before it writes the claim.) · key `approval-prevention-key:web-everything/web-everything#5554@d7de7d43dc0c655eb959c9c1899e5580474ab062`
- Also raised by web-everything/web-everything#5555 (finding 1: `we:backlog/6261-prevention-make-the-card-template-require-path-test-name-on.md:16` — Make the filer emit the 'Already tracked' line only for cards whose 'Also raised by' edit is staged in the same change. Add a check:standards rule that fails a card citing '#N → recorded as Also raised by' when card N lacks the idempotency key.)
- Also raised by web-everything/web-everything#5554 (finding 1: `we:backlog/6279-prevention-a-card-lint-requirement-that-a-card-widening-a-pe.md:22` — A check:standards or filer-side assertion that every card named in an 'Already tracked … recorded there' line contains the idempotency key or PR reference of this filing.) · key `approval-prevention-key:web-everything/web-everything#5554@9ba29c3bc1fee7b781e5cd0318bede78a60b401b`

## Acceptance

- [A1] Each #N in an Already tracked line has, on that card or staged in the same change, an Also raised by line with the same source PR, finding and key; the claim is written only after that. (from #6227, #6276, #6287, #6333, #6699, #6850)
  Test: we:scripts/operations/__tests__/land-prevention-card.test.mjs, case emitsTrackedClaimOnlyAfterTargetWrite
- [A2] Each numbered finding maps to exactly one Also raised by or own-card line, or an explicit merged-into note; otherwise the filer fails. (from #6334, #6601)
  Test: we:scripts/operations/__tests__/land-prevention-card.test.mjs, case failsWhenFindingHasNoSingleDestination
- [A3] After writing, raised-by lines plus filed findings plus skips with a reason equal the finding count. (from #6394)
  Test: we:scripts/operations/__tests__/land-prevention-card.test.mjs, case assertsFindingCountAfterWrite
- [A4] Distinct requests and destination cards keep the exact finding-to-card mapping before raised-by files are written. (from #7040)
  Test: we:scripts/operations/__tests__/land-prevention-card.test.mjs, case keepsExactFindingToCardMapping
- [A5] Each appended line ends with its exact event key in one code span, with no trailing punctuation, even when the finding text holds a placeholder key; a retry adds nothing. (from #6205)
  Test: we:scripts/lib/__tests__/card-dedupe.test.mjs, case alsoRaisedBy_preservesExactApprovalKeyDespiteKeyExampleInDescription
- [A6] A lint flags an Also raised by line written by the filer that lacks its key suffix. Every line the filer writes carries its key. (from #6871, #6889)
  Test: we:scripts/lib/__tests__/raised-by.test.mjs, case flagsNewFilerLineWithoutKey
- [A7] Already tracked references read review finding N with the original numbers, or the file:line, on a mixed tracked and untracked set. (from #6218, #6379)
  Test: we:scripts/lib/__tests__/card-dedupe.test.mjs, case rendersUnambiguousReviewFindingNumbers
- [A8] Relative references such as same as the X finding are expanded or removed. (from #6850)
  Test: we:scripts/operations/__tests__/land-prevention-card.test.mjs, case expandsRelativeFindingReference

## Review points (no automatic check)

- Split from 6322 (provenance writing).
- Today we:scripts/lib/card-dedupe.mjs keys only the first mention when every finding matched, and renumbers kept findings while the tracked note keeps original numbers. Both lines above change that.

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

## Also raised by (moved from merged cards)

- Also raised by web-everything/web-everything#5688 (finding 1: `we:backlog/5360-prevention-add-a-check-standards-rule-that-fails-a-card-movi.md:85` — A unit test on the 'Also raised by' appender asserting every appended line ends with · key approval-prevention-key:... , plus a check:standards rule that flags 'Also raised by' lines without a key.) · key `approval-prevention-key:web-everything/web-everything#5688@60d62f8d68721e9b8f2569dabe9b20ad64dfe821`
