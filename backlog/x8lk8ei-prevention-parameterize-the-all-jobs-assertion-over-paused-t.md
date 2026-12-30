---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/schedule/all.ts", "we:tools/org-database/local.mjs", "we:tools/live-adapters/send.mjs", "we:src/plateau/types/schedule/__tests__/all.test.mjs", "we:tools/org-database/__tests__/local.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Parameterize the All jobs assertion over paused true/false and absent/incomplete coverage, and classify m… (from plateauapp/plateau-app#393 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/schedule/all.ts:21` — Parameterize the All jobs assertion over paused true/false and absent/incomplete coverage, and classify missing runs independently of the displayed state.
2. `we:tools/org-database/local.mjs:130` — Add a deterministic test in we:scripts/org-database-first-start.test.mjs that forces initialization failure after file creation and asserts the database remains present and readable.
3. `we:tools/live-adapters/send.mjs:627` — Add 'the file and the key are gone' to the WAYS table in we:scripts/live-texts-lost.test.mjs, so that every loss runs against every sort of withdrawn content. Then either owe names and left-out fields back in that case, or list it in NOT_TOLD as a stated exception.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#393@1d1939972acd51d6134409763097296d8a8f9bff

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
