---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/open-texts.mjs", "we:scripts/live-open-ids.test.mjs", "we:tools/live-adapters/__tests__/open-texts.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Turn the default round: in a field of ids, a name with letters and a number goes whole only if every piec… (from plateauapp/plateau-app#455 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/open-texts.mjs:528` — Turn the default round: in a field of ids, a name with letters and a number goes whole only if every piece, split on anything that is no letter or digit, is a number, hash, part of a step or plain leading code; anything else goes as a mark. Add a generated test that joins the pieces with each of '--', '/', ':', '#', '+', blank, a trailing sign and a non-ASCII letter, in every kind, and expects a mark.
2. `we:tools/live-adapters/open-texts.mjs:629` — Look for the step-name form inside written texts as well, and add the name in x-branch to the marked names. Pin it with a test on a change without itemChangeLink and a note naming an absent step.
3. `we:tools/live-adapters/open-texts.mjs:776` — Have openFits refuse any id field where isStepName is true, with a test that an unmarked step name makes openFits false. A standing test could require every list-free rule of openRecords to be asked in openFits too.
4. `we:tools/live-adapters/open-texts.mjs:523` — Share the marks of held step names between the kinds on the sender, so that a name held in one is marked in all, with a test that holds a step in the Plan and asks Reviews and Changes for its name.
5. `we:scripts/live-open-ids.test.mjs:363` — A check on pull requests that each test name quoted in the description's table is found in the named test file at the head commit.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#455@bff5de189b2242b025bac56f0ea5e7b79b0b082a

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
