---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/pnpm-setup.test.mjs", "we:scripts/setup-pnpm.mjs", "we:scripts/__tests__/setup-pnpm.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a cancel callback to the stream fixture, record its invocation, and require the named download-limit… (from plateauapp/plateau-app#412 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/pnpm-setup.test.mjs:192` — Add a cancel callback to the stream fixture, record its invocation, and require the named download-limit test to assert cancellation.
2. `we:scripts/setup-pnpm.mjs:48` — Add two cases to the 'refuses a first part with' table: a key two levels deeper than its parent, and a child under `configDependencies: {}`. For the class: a mutation run over we:scripts/setup-pnpm.mjs in CI that fails when a changed condition leaves every test green.
3. `we:scripts/setup-pnpm.mjs:31` — Add cases that expect 'exactly two parts' for `---\r` and `---\u2028` as the second separator, for text before the first separator, and for a third part. The same CI mutation run over we:scripts/setup-pnpm.mjs would catch the class.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#412@139b10d298fbd36279255d01cc7ff048f6ad6076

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
