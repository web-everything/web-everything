---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/send.mjs", "we:scripts/live-open-ids.test.mjs", "we:tools/live-adapters/open-texts.mjs", "we:tools/live-adapters/__tests__/send.test.mjs", "we:tools/live-adapters/__tests__/open-texts.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic sender test that fails a reading before withdrawal acknowledgement and asserts that r… (from plateauapp/plateau-app#452 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/send.mjs:2068` — Add a deterministic sender test that fails a reading before withdrawal acknowledgement and asserts that retries remain owed until acknowledgement.
2. `we:scripts/live-open-ids.test.mjs` — Extend the named test with a held-ID count key and an unrelated count, asserting selective removal.
3. `we:scripts/live-open-ids.test.mjs` — Add a deterministic sender test named 'withdraws an additional held list entry while the preceding delivery is unanswered', asserting immediate withdrawal after acknowledgement.
4. `we:tools/live-adapters/open-texts.mjs:511` — Share one pattern for an item's name between we:backlog.mjs and we:tools/live-adapters/open-texts.mjs, and send the capital form as a mark in the fields of namesItem. Add a table test that runs every form we:backlog.mjs accepts, with a held title, through the real readers of the other kinds and asserts that no word is left.
5. `we:tools/live-adapters/open-texts.mjs:515` — Let an unclear name go as a mark: take as dated only a real day or month with no words behind it, and strip a leading '#' or folder before the match. Put each shape from a review finding into the table test over all real readers.
6. `we:tools/live-adapters/open-texts.mjs:513` — Narrow the hyphen form to the parts that exist (S and a number), and take it only right behind the number or where the same delivery names the item with that part. Add rows such as '314-still-takes-SHA1' to the test 'of Reviews: an item of the backlog by its file's name, whoever holds it'.
7. `we:tools/live-adapters/open-texts.mjs:73` — Look for an item's number and file name in each part of x-branch between slashes, by the rule for ids. Add a test that no word of a listed item's file name is left in any field of a change that names it.
8. `we:tools/live-adapters/send.mjs:1033` — Keep state.texts until a newer judged reading replaces it, or keep owed while there are no texts to ask. Add a send test with a failed reading between the tie and the delivery.
9. `we:tools/live-adapters/send.mjs:2071` — Add a send test with a list field where one entry is held and a second comes to be held, once with a yes and once with the first delivery unanswered.
10. `we:tools/live-adapters/open-texts.mjs:664` — Add a record with a count named after the held step to the test 'nor in a text beside it that names the step'.
11. `we:tools/live-adapters/open-texts.mjs:538` — Add the pair '314-blue-lamp' and '314_blue-lamp' to 'keeps a number alone and a name with that number apart, and a part as it is', and two gates to 'says of each pool of workspaces by itself what went and what is held'.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#452@5dded0cc19ff50c6eaf62a748f782b618007fd30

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
