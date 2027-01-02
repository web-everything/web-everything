---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/data/data-screen.ts", "we:src/plateau/types/holds/details.ts", "we:src/plateau/types/plan/read.ts", "we:src/plateau/data/__tests__/data-screen.test.mjs", "we:src/plateau/types/holds/__tests__/details.test.mjs", "we:src/plateau/types/plan/__tests__/read.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — In draw(), also assert that '.pl-words' is not hidden when unknownLine is not empty, and hidden when it i… (from plateauapp/plateau-app#454 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/data/data-screen.ts:321` — In draw(), also assert that '.pl-words' is not hidden when unknownLine is not empty, and hidden when it is. As a gate, a check:standards rule can ask page tests to read visible text through the existing shownText helper instead of textContent.
2. `we:src/plateau/types/holds/details.ts:14` — Assert one exact holdEntry note, and open each type's detail entries in the unknown-word loop. As a gate, a check:standards rule can refuse a template text in src/plateau/types where '}.${' joins two sentences without a space.
3. `we:src/plateau/types/plan/read.ts:40` — One shared lookup helper in we:src/plateau/data/words.ts built on Object.hasOwn, and a check:standards rule that refuses 'DICTIONARY[record field] ?? fallback' in src/plateau/types.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#454@1c55582aae7fadea4ac5e71e50e07e6f57518f62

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
