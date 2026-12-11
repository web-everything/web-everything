---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/ci-fleet-key.test.mjs", "we:scripts/ci/__tests__/ci-self-workflow.test.mjs"]
dateOpened: "2026-12-10"
tags: []
---

# Prevention — Extend the deterministic checker to inspect workflow-level env and add the named negative fixture… (from web-everything/web-everything#7814 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/ci-fleet-key.test.mjs:34` — Extend the deterministic checker to inspect workflow-level env and add the named negative fixture with an assertion that the inherited key produces a violation.
2. `we:scripts/ci/__tests__/ci-self-workflow.test.mjs:55` — Add an assertion that wc.secrets.FUI_READ_TOKEN.required is false to the existing deterministic test.
3. `we:scripts/ci/__tests__/ci-fleet-key.test.mjs:34` — Have the scanner run JSON.stringify(doc) minus the `on` key on reachable workflows, i.e. a whole-document search for KEY, not a per-job one. Add a negative fixture for a workflow-level env.
4. `we:scripts/ci/__tests__/ci-fleet-key.test.mjs:16` — Invert the classification so that every workflow is scanned unless it is on the explicit EXEMPT list. Alternatively, treat `push` without a branches filter of exactly [main] as reachable. Add a negative fixture for a push to any branch.
5. `we:scripts/ci/__tests__/ci-fleet-key.test.mjs:33` — Extend the deterministic scanner to reject fleet-key references in workflow-level env and add the named negative fixture, asserting a violation even when the job itself contains no key reference.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7814@f597b346d4f0058630a4eb75adafea0a33953e76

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
