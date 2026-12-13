---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/unknown-prefix-scan.mjs", "we:scripts/operations/__tests__/unknown-prefix-scan.test.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Prevention — Add a CLI refuses invalid invocation case for zero, two and empty-string arguments, asserting exi… (from web-everything/web-everything#7841 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/unknown-prefix-scan.mjs:35` — Add a `CLI refuses invalid invocation` case for zero, two and empty-string arguments, asserting exit 1, `invalid-input` on stderr and no list calls. As a class guard, a review lens requiring one test per refusal reason string in a CLI.
2. `we:scripts/operations/unknown-prefix-scan.mjs:28` — Require `records.length > 0` for `cleared` and add a test that an empty corpus does not clear. As a class guard, a review lens or test convention that every all-clear check has an empty-input case.
3. `we:scripts/operations/unknown-prefix-scan.mjs:35` — Add the table-driven invalid-invocation test to the automated suite as a deterministic guard.
4. `we:scripts/operations/unknown-prefix-scan.mjs:35` — Add the named parameterized test to the scanner suite and run it in the required test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7841@341e633a5bc5944e7be71280e381cf13047154d1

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
