---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/explorer/details.ts", "we:src/plateau/types/explorer/sums.test.ts", "we:tools/live-adapters/send.mjs", "we:tools/live-adapters/read-source.mjs", "we:src/plateau/types/explorer/__tests__/details.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs", "we:tools/live-adapters/__tests__/read-source.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a deterministic list-to-detail integration test with distinct members sharing an ID, asserting the se… (from plateauapp/plateau-app#462 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/explorer/details.ts:48` — Add a deterministic list-to-detail integration test with distinct members sharing an ID, asserting the selected member’s name and token amounts.
2. `we:src/plateau/types/explorer/sums.test.ts:156` — Extend the named test to mount the real detail controller, open a loading sum sheet, deliver its members, and assert that session rows appear without manually rebuilding the sheet.
3. `we:tools/live-adapters/send.mjs:1477` — Keep the names of a kind that is no longer listed (or free them only by a deliberate step), and add a test in we:scripts/live-open-kinds.test.mjs that takes the holding kind off `hosted.kinds` and expects no later delivery of another kind to say the name. For the class: a table test that applies every settings change that reduces what goes (kinds, openTexts, leaveOut) and asserts that no delivery afterwards says a text that was held before.
4. `we:tools/live-adapters/send.mjs:1049` — Pass the held names into `heldTotals` and `takenBy` too, and add a test that runs over every sent kind that can carry a written text and feeds it a name held by the plan.
5. `we:tools/live-adapters/read-source.mjs:143` — One test that puts a made-up secret and a home path into an `x-sums` and an `x-beside` record and expects neither in the reader's answer; better, one that goes over every field `readSource` passes on beside the records.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#462@695e74a059e61a5c6ec869fc040e17a4a167b579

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
