---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/adapters/usage.mjs", "we:scripts/live-session-names.test.mjs", "we:tools/live-adapters/README.md", "we:tools/live-adapters/adapters/__tests__/usage.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a case to we:scripts/live-usage.test.mjs that calls usage.read with options.names: { planner: 'guard'… (from plateauapp/plateau-app#384 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/adapters/usage.mjs:124` — Add a case to we:scripts/live-usage.test.mjs that calls usage.read with `options.names: { planner: 'guard' }` and expects no standing record. For the class: a planted-error check in CI that removes each `nameHeld`, `gainHeld`, `pairHeld` and `jobHeld` call in turn and requires a failing test.
2. `we:scripts/live-session-names.test.mjs:303` — In the off case, write a changed reading after the site's first answer, then assert that no x-name, x-sentence or standing line was sent. For the class: each default-off switch of the sender gets a planted-error check that must fail its own 'off' test.
3. `we:tools/live-adapters/README.md:295` — Describe the guard in one README section and link to it from the other. A small check:standards rule could refuse the phrase 'Later prompts are not looked at' while we:signs.mjs exports SECURITY_MESSAGE.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#384@9bbf15ff7960f1fc6da51cc6e9a68b2e10f6dab4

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
