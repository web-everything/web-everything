---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/intents/collection-operations.json", "we:src/_includes/project-webbehaviors.njk"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a machine-checked guarantee-to-test manifest requiring each behavioral guarantee to reference… (from web-everything/web-everything#8252 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/intents/collection-operations.json:121` — Add a machine-checked guarantee-to-test manifest requiring each behavioral guarantee to reference an existing named test and its observable assertion.
2. `we:src/_includes/project-webbehaviors.njk:21` — Require behavioral documentation examples to reference named executable contract tests through a validated guarantee-to-test manifest.
3. `we:src/_data/intents/collection-operations.json:107` — Add a conformance case asserting the rendered range with an omitted total, and require behavioral documentation changes to reference named conformance cases.
4. `we:src/_data/intents/collection-operations.json:121` — Require named conformance references for settled behavioral guarantees, backed by assertions on announcement count, politeness, and the active element.
5. `we:src/_includes/project-webbehaviors.njk:21` — Exercise documented names and custom-command examples in deterministic integration tests, and gate changes to those examples on named test references.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8252@b3352807a5980c57cc6d3ba0d1bc315490283d0c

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
