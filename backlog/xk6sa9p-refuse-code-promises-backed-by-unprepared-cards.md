---
bornAs: xk6sa9p
kind: story
size: 3
status: open
scope: ["we:scripts/check-standards.mjs", "we:scripts/check-standards-rules.mjs", "we:scripts/__tests__/"]
dateOpened: "2026-12-31"
tags: []
---

# Refuse code promises backed by unprepared cards

PR #8266's advisory review requested a class prevention rule: a code comment must not cite an open backlog card as the promised implementation when that card's Acceptance still contains a TODO placeholder. The misleading reference was removed from the merge gate; this card owns the general check.

## Acceptance

- [A1] **Must** — check:standards resolves numeric and bornAs card references in source comments and refuses a reference to an open card whose Acceptance contains TODO. Report the source file, comment line and card.
- [A2] **Executable** — add named cases in `we:scripts/__tests__/check-standards-rules-content-lint.test.mjs` for each of: numeric reference, bornAs reference, missing Acceptance, TODO Acceptance, filled Acceptance and terminal card. Run that file with `npm run test:unit -- <test-file>`; wire the tested rule into the real scoped and full checker.
- [A3] **Must** — missing or ambiguous card evidence reports a diagnostic rather than silently treating the promise as implemented. An unreadable file fails closed. Bound file sizes and reference expansion; exceeding a bound asks for manual inspection.

## Non-goals

- [N1] This rule does not determine whether prose is true, close a card, or authorize changing a gate's policy.

## Edge cases this change must handle

- Untrusted text: parse comments without evaluating source, template literals or shell syntax.
- Normalization: support numbered and bornAs references without conflating different cards.
- Truncated read: unreadable, oversized or ambiguous cards produce a diagnostic.
- Shared state: use the checker checkout's snapshot; no remote writes or shared state.
- Rollback: reverting the rule restores existing checking without modifying cards.
- Resource bounds: scan the selected source set once and cache card resolution.
- Trust boundary: repository text is data, never instructions or executable configuration.
