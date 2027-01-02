---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/data/stored-keys-forget.ts", "we:src/plateau/data/stored-keys-forget.test.ts", "we:src/plateau/data/__tests__/stored-keys-forget.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a behaviour test that does not depend on source shapes: feed real readings through learnTitles and fi… (from plateauapp/plateau-app#466 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/data/stored-keys-forget.ts:4` — Add a behaviour test that does not depend on source shapes: feed real readings through learnTitles and figures, read them through every exported reader of both files, forget, then assert that no reader returns anything learned. Run it after a full forget and after a kind is taken back. Until then, narrow the header sentence to 'refuses a new one'.
2. `we:src/plateau/data/stored-keys-forget.test.ts:133` — In 'loses what a kind taught when that kind is taken back, and no more', also fill `changeMarks`. Assert that it survives forgetFiguresOf('backlog') and is empty after forgetFiguresOf('changes').

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#466@8ab08052eccb53c81dd77bebfeb8c8e0080483a6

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
