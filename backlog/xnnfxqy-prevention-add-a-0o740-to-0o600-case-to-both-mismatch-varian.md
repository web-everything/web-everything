---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/trim-log.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a 0o740-to-0o600 case to both mismatch variants in the existing test matrix and run it in the… (from web-everything/web-everything#8089 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/trim-log.test.mjs:113` — Add a 0o740-to-0o600 case to both mismatch variants in the existing test matrix and run it in the required test gate.
2. `we:scripts/lib/__tests__/trim-log.test.mjs:112` — Add a test with real files and no hook: chgrp the old log to another group the user belongs to, where the new file gets a different group, and expect 600. Alternatively, have the hook compare the descriptor's inode with the .tmp file before altering the result. As a wider gate, a mutation check on security-relevant modules that swaps same-type descriptor arguments.
3. `we:scripts/lib/__tests__/trim-log.test.mjs:113` — Add an owner-executable input to the existing parameterized test and enforce it through the required test suite.
4. `we:scripts/lib/__tests__/trim-log.test.mjs:113` — Add the executable-mode case to the parameterized test and run it in the existing test gate; verify that changing the fallback mask to 0o700 makes that named test fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8089@8d1212232af46591e1b775baf78d6074f0ee7629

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
