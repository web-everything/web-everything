---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/data/drawable.ts", "we:src/plateau/types/goal/model.test.ts", "we:src/plateau/types/flows/details.ts", "we:src/plateau/data/__tests__/drawable.test.mjs", "we:src/plateau/types/flows/__tests__/details.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic regression to we:drawable.test.ts requiring recovery to retain a mutually dependent v… (from plateauapp/plateau-app#426 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/data/drawable.ts:43` — Add a deterministic regression to we:drawable.test.ts requiring recovery to retain a mutually dependent valid pair while excluding a malformed third record.
2. `we:src/plateau/types/goal/model.test.ts` — Include test modules in a no-emit TypeScript CI check that rejects unresolved type names.
3. `we:src/plateau/types/flows/details.ts:65` — Add one test over every data type: call each opens.lists entry with an invented `of` against the sample and require either null or a title that does not contain the invented words. New pages are then covered without being named.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#426@827ef64aef25bb265764eb735fe4ba799f2b6a50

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
