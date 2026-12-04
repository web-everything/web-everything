---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/held-cards-io.mjs", "we:scripts/__tests__/held-cards-io.test.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Prevention — Add a refusal case --item=2n to the it.each table so the comment's claim is pinned by a test, or… (from web-everything/web-everything#7781 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/held-cards-io.mjs:89` — Add a refusal case `--item=2\n` to the it.each table so the comment's claim is pinned by a test, or delete the lookahead and its comment. A lint rule flagging `$(?![\s\S])` in non-multiline JS regexes as redundant would catch this class of mistake.
2. `we:scripts/held-cards-io.mjs:89` — Add a refusal row `['--item=2\n', ['item-flag-invalid: 2\n']\]` to the it.each table. More generally, a review lens or check:standards rule that requires a named test for every inline comment stating a guarantee ('must', 'would accept', 'never').
3. `we:scripts/held-cards-io.mjs:90` — Add a deterministic trailing-newline case to the existing refusal test table, asserting the exact invalid-token diagnostic and absence of side effects.
4. `we:scripts/held-cards-io.mjs:89` — Add the trailing-newline case to the automated refusal matrix and verify that removing the absolute-end guard makes that named test fail.
5. `we:scripts/held-cards-io.mjs:90` — Add a refusal row `['--item=2\n', ['item-flag-invalid: 2\n']\]`. More generally, a review lens that pairs each 'Require/never/refuses' code comment with a test row.
6. `we:scripts/held-cards-io.mjs:236` — Have the shared CLI flag parser refuse a repeated key (or collect repeats into an array), with a unit test for it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7781@e73edeb256d4b82e9ebd822baa688ccbda42e14c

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
