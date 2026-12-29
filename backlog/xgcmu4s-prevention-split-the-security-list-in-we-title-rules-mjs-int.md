---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/reports.mjs", "we:tools/live-adapters/send.mjs", "we:tools/live-adapters/clear-reports.mjs", "we:tools/live-adapters/__tests__/reports.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs", "we:tools/live-adapters/__tests__/clear-reports.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Split the security list in we:title-rules.mjs into topic words and attack names, reuse the attack names i… (from plateauapp/plateau-app#386 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/reports.mjs:83` — Split the security list in we:title-rules.mjs into topic words and attack names, reuse the attack names in A_WEAKNESS, and add a test in we:scripts/live-reports.test.mjs that every attack name is held in a report.
2. `we:tools/live-adapters/send.mjs:1086` — Add a case to we:scripts/live-reports-sender.test.mjs in which the reader lets through a report naming the user or a known owner, and assert that it never reaches the site.
3. `we:tools/live-adapters/clear-reports.mjs:105` — Add a case to we:scripts/live-reports-clear.test.mjs that shows a report and a review point holding an escape code and a zero-width character, and assert that both are printed as their numbers.
4. `we:tools/live-adapters/clear-reports.mjs:174` — Add a case to we:scripts/live-reports-rule-hold.test.mjs with an entry holding userInfo().username and one with a configured repository owner, and assert that both are in the word's held list.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#386@61661a6fb6249941d24866e8afc7195dac7e9117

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
