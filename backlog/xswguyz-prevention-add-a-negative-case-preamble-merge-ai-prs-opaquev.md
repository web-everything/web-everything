---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/enqueue-on-event.mjs", "we:scripts/lib/__tests__/enqueue-on-event.test.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Prevention — Add a negative case: preamble + merge-ai-prs ✗ OpaqueValue123: x must not contain OpaqueValue123.… (from web-everything/web-everything#7871 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/enqueue-on-event.mjs:771` — Add a negative case: preamble + `merge-ai-prs ✗ OpaqueValue123: x` must not contain `OpaqueValue123`. As a class guard, a review lens or check:standards rule requiring one reject-case test for every allowlist regex that gates published log text.
2. `we:scripts/lib/enqueue-on-event.mjs:817` — Table-test firstStderrErrorLine for each classifier branch at both positions (first line and behind preamble), so a change to one position's output is an explicit assertion.
3. `we:scripts/lib/enqueue-on-event.mjs:817` — Search SCRIPT_FAILURE_LINE first and SCRIPT_FAILURE_CLASS only as a fallback, with a regression test containing a generic failure line before a fast-drain one.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7871@d7e64a31629fbea4dda9f142f3b95ed7c7ed93ca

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
