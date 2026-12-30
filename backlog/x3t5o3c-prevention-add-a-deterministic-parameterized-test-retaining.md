---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/kept-page.test.ts", "we:src/plateau/data/live.ts", "we:tools/live-adapters/reports.mjs", "we:tools/live-adapters/private.mjs", "we:scripts/live-rules-count.mjs", "we:scripts/live-reports-count.test.mjs", "we:src/plateau/data/__tests__/live.test.mjs", "we:tools/live-adapters/__tests__/reports.test.mjs", "we:tools/live-adapters/__tests__/private.test.mjs", "we:scripts/__tests__/live-rules-count.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic parameterized test retaining record identifiers while changing each tracked text fiel… (from plateauapp/plateau-app#396 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/kept-page.test.ts:120` — Add a deterministic parameterized test retaining record identifiers while changing each tracked text field, asserting reload and removal of the old displayed content.
2. `we:src/plateau/kept-page.test.ts:104` — Give back() in we:src/plateau/kept-page.test.ts a default page.reload spy, and make every 'stays covered' test assert that reload was not called and that the words are still in the body. A shared expectCovered() helper would hold this for the whole class. Add a case for a 404 with an HTML body.
3. `we:src/plateau/data/live.ts:548` — Drive the kept-page test from a table of every text field in TEXTS, taking back one field at a time while the rest of the record stays, and compare that table with the text specs (TITLE, SENTENCE, NAME, GAIN) in we:figures.mjs so that a new text field without a case fails.
4. `we:tools/live-adapters/reports.mjs:108` — Add '2-FA is disabled', 'M-FA is disabled' and 'T-L-S is off' to the 'stays home' list, and for each new reading or pattern keep at least one example that only it catches, checked by a small mutation test over the reading list.
5. `we:tools/live-adapters/private.mjs:23` — Build both rules from one shared list of code words, and add a table test that runs each code word with one group and with two groups of digits and expects the same answer.
6. `we:scripts/live-rules-count.mjs:31` — Exit 1 with a fixed sentence on an unknown or valueless option, on a report file that is not a list, and when no text was read; add a test for each, and one where --old points to rules that hold less so that 'newly held' is above zero.
7. `we:scripts/live-reports-count.test.mjs:16` — Add a deterministic test named 'counts newly held and no longer held texts' in we:scripts/live-reports-count.test.mjs using different adapter fixtures and asserting both nonzero counts.
8. `we:src/plateau/kept-page.test.ts:17` — Add a deterministic test named 'drops a withdrawn session sentence without a session name' in we:src/plateau/kept-page.test.ts, asserting revalidation, removal of old content, and reload after the sentence is withdrawn.
9. `we:src/plateau/kept-page.test.ts:16` — Add we:plateauapp/plateau-app/src/plateau/kept-page.test.ts case 'revalidates a sentence-only session before restoring visibility', asserting that removing x-sentence from the same session record clears the old page and requests reload; require this named test to fail when sentence tracking is removed.
10. `we:src/plateau/data/live.ts:579` — Add we:plateauapp/plateau-app/src/plateau/kept-page.test.ts case 'stays covered without reloading on HTML withdrawal-status responses', parameterized over 404, 410 and matching-problem 503, asserting hidden visibility and no reload; require it to fail when the content-type guard is removed.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#396@8fa8b34735477e329f10b89b43f24f468c20246d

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
