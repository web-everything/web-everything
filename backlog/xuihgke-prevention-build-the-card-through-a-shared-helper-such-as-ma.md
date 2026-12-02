---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/main-ci-red-io.mjs", "we:scripts/lib/failure-record-fields.mjs", "we:scripts/conveyor/__tests__/main-ci-red-io.test.mjs", "we:scripts/lib/__tests__/failure-record-fields.test.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Build the card through a shared helper, such as mainRedCard(sha), that coerces with String(sha ??… (from web-everything/web-everything#7753 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/main-ci-red-io.mjs:141` — Build the card through a shared helper, such as `mainRedCard(sha)`, that coerces with `String(sha ?? '')` and has a unit test for the empty case. A lint rule is not warranted for this.
2. `we:scripts/lib/failure-record-fields.mjs:34` — Make the path component an allow-list, e.g. /^[A-Za-z0-9._\/-]+$/ (printable ASCII with no backslash), and add FRF-V1 vectors for '\x1b', '\x00' and '\\..\\'. As a class-level gate, add a check:standards rule that any exported validator whose doc says 'strict' must have a vector table with a control-character rejection row.
3. `we:scripts/lib/failure-record-fields.mjs:26` — Add a serialized-object rejection assertion to the named adapter test and run it in CI; verify that removing the adapter-specific guard makes that test fail.
4. `we:scripts/lib/failure-record-fields.mjs:27` — Add the named rejection test to the CI suite and verify that removing the adapter-specific object rejection makes it fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7753@baab83f929cc7a4da5aa691a24f116eda1bad3d4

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
