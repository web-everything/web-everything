---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Move the final file check into an exported pure function (source, target, tagName). Give it a tab… (from web-everything/web-everything#8316 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/gen-wrapper/genWrapper.mjs:880` — Move the final file check into an exported pure function (source, target, tagName). Give it a table test with sources that must be refused: a foreign `if`, a second `$waits`, a changed `whenDefined` body and an extra statement. To catch the whole class, run a mutation check on the refusal branches of the generator.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8316@8f016b4cf91e9884c8b40809e00234513fe734f7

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
