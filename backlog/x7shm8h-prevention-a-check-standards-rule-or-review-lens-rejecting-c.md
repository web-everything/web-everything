---
kind: story
size: 3
parent: "800"
status: open
scope: ["we:scripts/__tests__/intents-plugs-fold-acceptance.test.mjs", "we:scripts/__tests__/intents-plugs-fold-contracts.test.mjs", "we:backlog/xj4p8q2-intents-plugs-fold-review-prevention.md", "we:tests/content/intents-plugs-fold.spec.ts", "we:scripts/lib/intents-plugs-fold-contracts.mjs", "we:scripts/lib/__tests__/intents-plugs-fold-contracts.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — A check:standards rule (or review lens) rejecting committed tests that compare whole live src/_da… (from web-everything/web-everything#7908 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:scripts/__tests__/intents-plugs-fold-acceptance.test.mjs:23` — A check:standards rule (or review lens) rejecting committed tests that compare whole live src/_data records to a frozen fixture. One-time diff oracles should compare against the merge base outside the permanent suite.
2. `we:scripts/__tests__/intents-plugs-fold-acceptance.test.mjs:18` — Assert Object.keys(actual).at(-1) === 'designSystemResearch' in the research case, or enforce key placement in a check:standards intent-shape rule.
3. `we:scripts/__tests__/intents-plugs-fold-contracts.test.mjs:8` — Already filed as A7 in we:backlog/xj4p8q2-intents-plugs-fold-review-prevention.md: a documentation gate covering all ten summaries. It is not yet an existing gate.
4. `we:backlog/xj4p8q2-intents-plugs-fold-review-prevention.md:17` — Already filed as A3 in the same card: a PR-open gate requiring the Acceptance evidence sections. It is not yet an existing gate.
5. `we:tests/content/intents-plugs-fold.spec.ts:1` — A check:standards rule that every Playwright testMatch directory is run by a CI job or explicitly listed as manual-only.
6. `we:scripts/lib/intents-plugs-fold-contracts.mjs:11` — Add a check:standards rule that validates `designSystemResearch[].reference` as https for every intent, with named tests that pass the same http: or javascript: value as both actual and source. Backlog card xj4p8q2 A3 already asks for entry-shape validation with malformed-entry tests; name the scheme case there.
7. `we:scripts/__tests__/intents-plugs-fold-acceptance.test.mjs:43` — Add table-driven malformed-entry tests with one case per predicate clause, passing the same invalid array as both actual and source, as part of the entry-shape validation in card xj4p8q2 A3.
8. `we:scripts/__tests__/intents-plugs-fold-acceptance.test.mjs:15` — Add a one-line assertion that `Object.keys(actual).at(-1) === 'designSystemResearch'` to the intent test, or a key-order rule in check:standards.
9. `we:tests/content/intents-plugs-fold.spec.ts:28` — Add a check:standards rule that fails when a spec directory matched by we:playwright.config.ts is not run by any workflow job unless it is explicitly listed as local-only, and give the content lane a CI job under #800. Card xj4p8q2 A3 covers recording the rendered-page and accessibility evidence in the PR but not running the spec in CI.
10. `we:scripts/__tests__/intents-plugs-fold-acceptance.test.mjs:11` — Implement the evidence gate filed in we:backlog/xj4p8q2-intents-plugs-fold-review-prevention.md A5/A6, requiring pinned upstream revisions, named tests and assertions for omitted and explicit settings.
11. `we:scripts/__tests__/intents-plugs-fold-contracts.test.mjs:8` — Implement the behavioral-sentence evidence gate already filed under backlog A1/A4/A7, requiring repository, revision, named runtime case and observable assertion for every summary claim.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 10 → #5360, finding 13 → #5360.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7908@8a45858bde47fde07a04e75b0bc21cb3cd865210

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
