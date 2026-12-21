---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/intents/feedback.json"]
dateOpened: "2026-12-21"
tags: []
---

# Prevention — Add a check:standards rule that validates every intents/*.json designSystemResearch entry: non-em… (from web-everything/web-everything#7891 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/intents/feedback.json:36` — Add a check:standards rule that validates every intents/*.json designSystemResearch entry: non-empty `system`, `components` as an array of strings, non-empty `keyInsight`, and `reference` as an https URL. Add a PR-body lint that fails when the body claims tests but the net diff has no *.test.* or *.spec.* file.
2. `we:src/_data/intents/feedback.json:80` — Add a review-lens note in we:docs/agent/design-first.md saying that keyInsight states facts about the system and that caveats go in researchGaps. Optionally add a check:standards lint that flags phrases like 'page read' or 'URL served' in keyInsight.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7891@bd3fbed38831869b03b2dfe8f55efe52393c0b28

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
