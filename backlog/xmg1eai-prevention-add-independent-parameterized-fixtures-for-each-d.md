---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/diagnostics/capture.ts", "we:src/wip/glance/glance-requests-view.ts", "we:src/wip/glance/glance-view.ts", "we:src/diagnostics/__tests__/capture.test.mjs", "we:src/wip/glance/__tests__/glance-requests-view.test.mjs", "we:src/wip/glance/__tests__/glance-view.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add independent parameterized fixtures for each descendant selector and a targeted mutation gate requirin… (from plateauapp/plateau-app#349 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/diagnostics/capture.ts:47` — Add independent parameterized fixtures for each descendant selector and a targeted mutation gate requiring the named test to fail when each selector is removed.
2. `we:src/diagnostics/capture.ts:47` — Add a named case to we:private-labels.test.ts with a filled textarea and a contenteditable inside an unmarked wrapper, asserting labelOf(wrapper) is 'private text'. For the class: a mutation check over the selector constants in we:src/diagnostics/capture.ts.
3. `we:src/wip/glance/glance-requests-view.ts:77` — Add a 'sent' view case with a rejected request, and in each page case assert that every element outside data-fixed is labelled exactly 'private text', which fails when a mark is missing whatever the text length.
4. `we:src/wip/glance/glance-view.ts:399` — Extend the board test with a distinct word in the decision titles, broadcast text and broadcast reasons, with the Message agents panel open. For the class: mark the whole board data-private and opt in the app's own words with data-fixed, as /decide does.
5. `we:src/diagnostics/capture.ts:28` — In selectorOf, leave out ids of elements inside a data-private part, and give the /decide test a decision id that contains a sample word so the existing whole-log assertion covers it.
6. `we:src/diagnostics/capture.ts:47` — Add a deterministic parameterized test for textarea and contenteditable descendants outside data-private, asserting that their ancestors receive the label 'private text'.
7. `we:src/diagnostics/capture.ts:47` — Add a deterministic parameterized regression test in we:src/wip/private-labels.test.ts covering textarea and contenteditable ancestors outside data-private, with and without aria-label; require it in CI.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#349@1a05caa3a96039e595a851321c17e1f3a61bb5f9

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
