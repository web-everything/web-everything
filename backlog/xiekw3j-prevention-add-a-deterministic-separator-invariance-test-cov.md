---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/open-texts.mjs", "we:scripts/live-open-texts.test.mjs", "we:scripts/deploy-config.test.mjs", "we:src/plateau/kept-page.test.ts", "we:tools/live-adapters/open-lists.mjs", "we:tools/live-adapters/send.mjs", "we:tools/live-adapters/__tests__/open-texts.test.mjs", "we:tools/live-adapters/__tests__/open-lists.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic separator-invariance test covering entries that begin inside a longer word. (from plateauapp/plateau-app#432 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/open-texts.mjs:216` — Add a deterministic separator-invariance test covering entries that begin inside a longer word.
2. `we:scripts/live-open-texts.test.mjs:602` — Add a deterministic test instrumenting filesystem reads and asserting their total bytes and requested ranges against the configured limit, including any explicit overflow sentinel.
3. `we:tools/live-adapters/open-texts.mjs:110` — A test table in we:scripts/live-open-texts.test.mjs that puts each exempt name beside each kind of way-in word and states for each whether it is held, so that a new exempt name needs a decision for each row.
4. `we:scripts/deploy-config.test.mjs:61` — A step in the procedure or script that hands out access which refuses while LIVE_OPEN_TEXTS is "yes"; or a setting for the number of readers that the deploy test checks together with LIVE_OPEN_TEXTS.
5. `we:src/plateau/kept-page.test.ts:131` — Add a case where the site sends the record without the date-like title and note, with nothing in their place; more widely, a mutation run over we:src/plateau/data/live.ts for the kept page's comparison.
6. `we:tools/live-adapters/open-lists.mjs:110` — Run the two size tests over both files with it.each, so that each reader of a list named in we:tools/live-adapters/open-lists.mjs has its own size case.
7. `we:tools/live-adapters/send.mjs:1618` — In "do not go while the file that says that some went cannot be written", also assert that no delivery of the kind without records went.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#432@124456c577d0aef0665fcb38f5c7a108b9563195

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
