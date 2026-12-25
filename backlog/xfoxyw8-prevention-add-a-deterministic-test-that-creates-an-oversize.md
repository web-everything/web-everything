---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/heavy-admission.mjs", "we:scripts/lib/trim-log.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs", "we:scripts/lib/__tests__/trim-log.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic test that creates an oversized log with explicit mode 0600, invokes the heavy… (from web-everything/web-everything#8069 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/heavy-admission.mjs:1313` — Add a deterministic test that creates an oversized log with explicit mode 0600, invokes the heavy-admission writer, and asserts the mode remains 0600 after trimming.
2. `we:scripts/lib/trim-log.mjs:17` — Pass the mode from the existing statSync result to the temporary write, and add a we:trim-log.test.mjs case that trims a 0600 file and expects 0600. For the whole class, add a check:standards rule that flags a write-temporary-then-rename over an existing file with no explicit mode.
3. `we:scripts/readiness/heavy-admission.mjs:1313` — In the 'both writers of remote-fallbacks.jsonl' test, create the log with mode 0600 and expect 0600 after the trim, for both writers. That one assertion covers this finding and the trimLog one.
4. `we:scripts/readiness/heavy-admission.mjs:1313` — Add the named permission-preservation regression test to the existing test gate, using an explicitly set file mode and checking it across trimming.
5. `we:scripts/readiness/heavy-admission.mjs:1313` — Add a deterministic regression test that sets an explicit restrictive mode, triggers trimming, and asserts the resulting mode is unchanged.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8069@4ed1cdbd040d5dac005e10d97069a14ac2e98cf8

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
