---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:blocks/sectioned-nav/SectionedNav.ts", "we:blocks/__tests__/unit/sectioned-nav/compact.test.ts", "we:blocks/sectioned-nav/__tests__/SectionedNav.test.mjs"]
dateOpened: "2026-12-19"
tags: []
---

# Prevention — Add a shared roving-focus helper for blocks that ignores events with altKey, ctrlKey or metaKey, plus a st… (from frontier-ui/frontierui#62 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:blocks/sectioned-nav/SectionedNav.ts:112` — Add a shared roving-focus helper for blocks that ignores events with altKey, ctrlKey or metaKey, plus a standards-check rule or shared test fixture that asserts modifier keys are not prevented.
2. `we:blocks/__tests__/unit/sectioned-nav/compact.test.ts:162` — Use a review-lens checklist item that every branch of a new attribute or config mapping gets a test, since a deterministic gate is impractical here.
3. `we:blocks/sectioned-nav/SectionedNav.ts:40` — A lint rule that flags a JSDoc block whose following declaration name does not match the {@link} or described symbol is not practical. Reviewers should check that doc comments stay adjacent to their declarations.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#62@85f84d6fb618a2fe984f13dc729ff167379cda86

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
