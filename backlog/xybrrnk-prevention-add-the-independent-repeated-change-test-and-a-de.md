---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router-example/account-change.mjs", "we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs", "we:tests/interaction/router-example.spec.ts", "we:src/_includes/block-descriptions/router-example/__tests__/account-change.test.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/ask-before-leaving.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add the independent repeated-change test and a deterministic mutation check requiring it to fail… (from web-everything/web-everything#8136 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router-example/account-change.mjs:46` — Add the independent repeated-change test and a deterministic mutation check requiring it to fail when empty() loses its !leaving condition.
2. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:12` — Add same-URL, different-operation cases and a deterministic mutation check requiring a named test to fail when step() omits navigationType.
3. `we:src/_includes/block-descriptions/router-example/account-change.mjs:46` — Add a named test: a change without a body, then content is added, then a second change; expect no draft. As a gate for the class, run a small mutation check over the router-example modules in which removing each guard condition must turn a named test red.
4. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:12` — Add a case to the same test in which the listener forwards the agreed step to the same address with history 'replace', and expect a new question. The mutation check proposed for we:src/_includes/block-descriptions/router-example/account-change.mjs would catch this class too.
5. `we:tests/interaction/router-example.spec.ts:1905` — Let the shared `page` fixture settle or stop any pending navigation after each test, so no test can hand one on. Also run the full spec a few times with retries 0 and fail on any flaky result.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8136@27ab681736d9a7118dcb139033d9be774a9a3e0e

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
