---
bornAs: xa4cib1
kind: story
size: 5
parent: "4075"
status: open
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/check-standards.mjs", "we:scripts/check-backlog-item.mjs", "we:scripts/__tests__/check-standards-rules-content-lint.test.mjs"]
dateOpened: "2026-10-09"
tags: []
---

# Prevention — Add a check:standards rule that errors on an open story card whose Acceptance section still conta… (from web-everything/web-everything#4604 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/5589-daemon-migrate-tool-fix-plist-rewrite-anchor-atomic-lock-tak.md:18` — Add a `check:standards` rule that errors on an open story card whose Acceptance section still contains 'TODO: a command' once the card is marked gated or approved. Today the rule only fires beside a mutation-proof claim.
2. `we:backlog/5589-daemon-migrate-tool-fix-plist-rewrite-anchor-atomic-lock-tak.md:14` — Add a check:standards rule that refuses to move a card from open to in-progress or ready while any `TODO:` placeholder remains in Acceptance, Non-goals, or Edge cases.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#4604@503a6d985a33c12ae157cfc4f756fd0d476a70c1

## Also raised by

- Also raised by web-everything/web-everything#5064 (finding 1: `we:backlog/5991-diagnose-unknown-prepare-result-failure-d286713ba96e5f50.md:28` — Add a check:standards rule that refuses to move a card from open to in-progress, or to land its fix, while any TODO placeholder remains in Acceptance or Edge cases. Have the filer pre-fill 'Untrusted text' for any card that reads ledger or terminal evidence.) · key `approval-prevention-key:web-everything/web-everything#5064@8e0dbff7d014b712fb8008c5969ed33c9dab901d`
- Also raised by web-everything/web-everything#5311 (finding 1: `we:backlog/6132-grouped-builds-a-single-digit-member-id-must-not-drop-resolu.md:14` — A write-gate or check:standards rule that rejects status:open cards containing 'TODO:' placeholders in Acceptance, Non-goals or Edge cases at file time. Alternatively it could allow them only for a draft status.) · key `approval-prevention-key:web-everything/web-everything#5311@727d7b8ba49a8e5dddca9dd4f0527776e50706a8`
- Also raised by web-everything/web-everything#5509 (finding 1: `we:backlog/6199-prevention-add-a-card-lint-in-check-standards-that-every-mus.md:21` — A check:standards rule or preparation gate that refuses to move a card past 'open/prepared' while Acceptance, Non-goals or Edge-case lines still contain 'TODO:'. This is likely the very lint this card describes, so it can be folded into it.)
- Also raised by web-everything/web-everything#5521 (finding 2: `we:backlog/6216-prevention-a-pr-description-vs-diff-claim-check-on-behaviour.md:32` — Have check:standards fail a card that moves from open to active or in-progress while it still contains TODO placeholders in Acceptance. This is the rule already tracked in #5360 and the xgtiq3o card.)
- Also raised by web-everything/web-everything#5525 (finding 4: `we:backlog/6219-overlap-yield-held.md:14` — Add a check:standards rule that fails when a backlog card with status active or a card referenced by a PR contains the scaffold 'TODO' placeholders in Acceptance, Non-goals or Edge cases.)
- Also raised by web-everything/web-everything#5559 (finding 1: `we:backlog/6260-review-referral-pause-counts-a-ruling-already-recorded-on-th.md:21` — Add a check:standards rule that fails when a backlog card moves from open to in-progress, or is put up for implementation review, while its Acceptance section still contains "TODO:" placeholders. Cards that are only captured and still open stay exempt.) · key `approval-prevention-key:web-everything/web-everything#5559@6c40caf000fe3c963c12540a9e8f9dc6446818ce`
- Also raised by web-everything/web-everything#5543 (finding 1: `we:backlog/6262-prevention-card-lint-plus-review-lens-when-prose-enumerates.md:20` — A check:standards rule the one #6023/#5590 already track that fails an open card whose Acceptance, Non-goals or Edge cases still contain TODO. Alternatively, have the filer seed [A1] from the finding text.) · key `approval-prevention-key:web-everything/web-everything#5543@9e3f1d6cd1368b839e8bde7c7e6e82cef7f81b39`
- Also raised by web-everything/web-everything#5551 (finding 2: `we:backlog/xekdulp-red-team-display-readers-ignore-saved-evidence-gate-decision.md:15` — A check:standards rule that fails a backlog card with status active and a TODO placeholder in Acceptance or the edge-case lines.)

## Acceptance

- [A1] An open card that is prepared, gated or approved, or a card in active status, with the scaffold TODO placeholder in Done when, Acceptance or edge cases is an error, with or without a proof claim. (from #5605, #4797, #5039, #4441)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case failsScaffoldPlaceholderOnGatedOrActiveCard
- [A2] Moving a card from open to in-progress or ready is refused while any TODO: remains in Acceptance, Non-goals or Edge cases. (from #5605)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case refusesStartWithTodoInSections
- [A3] A card with status resolved that still holds literal TODO markers or unchanged template boilerplate is refused. (from #4718)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case failsResolvedCardWithBoilerplate
- [A4] A card with a duplicated section heading (for example two Done when) is refused at file time. (from #4441)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case failsDuplicateSectionHeading
- [A5] A TODO left in a Done when item fails at file time once the card is prepared or filed as ready. (from #4441)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case failsTodoDoneWhenItemAtFiling
- [A6] Known leftover generator boilerplate (the scaffold hint lines) is rejected by the lint or a post-generation step. (from #4859)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case rejectsLeftoverGeneratorHint
- [A7] A card that moves, loosens or reorders a safety gate cannot keep TODOs in Done when or Edge cases. (from #5395)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case failsGateChangingCardWithTodo

## Review points (no automatic check)

- 5395 alternative: such a card states what stays protected (unpushed commits, stashes, dirty files).
- Many open filed cards, including most in this batch, still carry the placeholder, so plain captured cards must stay exempt or main goes red. The existing rule is UNFINISHED_ACCEPTANCE_RE in we:scripts/check-standards-rules.mjs.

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

## Also raised by (moved from merged cards)

- Also raised by web-everything/web-everything#5518 (finding 3: `we:backlog/6219-overlap-yield-held.md:1` — Add a check:standards rule that refuses an active card whose Acceptance or edge-case lines still contain the literal 'TODO'.)
