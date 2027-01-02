---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/adapters/sessionmap.mjs", "we:scripts/live-open-kinds.test.mjs", "we:scripts/live-open-send.test.mjs", "we:src/plateau/types/explorer/sums.test.ts", "we:tools/live-adapters/adapters/backlog.mjs", "we:tools/live-adapters/open-texts.mjs", "we:tools/live-adapters/send.mjs", "we:tools/live-adapters/adapters/__tests__/sessionmap.test.mjs", "we:tools/live-adapters/adapters/__tests__/backlog.test.mjs", "we:tools/live-adapters/__tests__/open-texts.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a deterministic regression test where recent runs exceed the byte budget but their aggregate fits, re… (from plateauapp/plateau-app#462 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/adapters/sessionmap.mjs:167` — Add a deterministic regression test where recent runs exceed the byte budget but their aggregate fits, requiring a deliverable map with an explicit completeness indication.
2. `we:scripts/live-open-kinds.test.mjs` — Extend the named integration test to await and assert restoration of the previously held name in both site's records.
3. `we:scripts/live-open-send.test.mjs` — Add a fake-clock test without overriding refusedMost that asserts no retry before 600000 milliseconds and a retry when that interval expires.
4. `we:src/plateau/types/explorer/sums.test.ts` — Mount the real detail controller in the named test, open a loading sum sheet, deliver its sessions, and assert that session links appear without reopening it.
5. `we:tools/live-adapters/adapters/backlog.mjs:109` — One table-driven test in we:live-backlog-code.test.mjs that puts each label and colon form through every wrapper (heading ranks, emphasis, code, trailing tag or backslash) and expects nothing below it. In the code, run the label and colon checks on plain(line) and on a heading's words before the heading branch continues.
6. `we:tools/live-adapters/open-texts.mjs:670` — Extend the test 'are held in a text of another kind where they stand as they are written' with a table of part forms (.S1.hold, -S1, prep- in front) for a two-word name, and match the held name inside the written name at its separators.
7. `we:tools/live-adapters/send.mjs:383` — Tell a missing or damaged names file apart from an empty one, and hold open texts until each listed kind was read once or has failed. Pin it with a test that starts with no file and lets the kind with the name be read first.
8. `we:tools/live-adapters/open-texts.mjs:491` — A named test with a held change, one own step and four runs of sums with other steps of it, which expects the own step to be held.
9. `we:tools/live-adapters/send.mjs:756` — A variant of the existing restart test in which the count file cannot be opened at the start and can be a few ticks later.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#462@aaaf5f4ec4c5ab54a4497af0ee7c47efd4b2d65c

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
