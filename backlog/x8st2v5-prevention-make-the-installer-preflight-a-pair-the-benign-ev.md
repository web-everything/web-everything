---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/guard-lane-install.mjs", "we:scripts/__tests__/guard-lane-install.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Make the installer preflight a pair: the benign event must exit 0 and a known-deny event (a probe… (from web-everything/web-everything#7714 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/guard-lane-install.mjs:169` — Make the installer preflight a pair: the benign event must exit 0 and a known-deny event (a probe path inside a primary of the clone's own workspace) must exit 2. As a review lens: any preflight of a fail-open component must include a negative case.
2. `we:scripts/__tests__/guard-lane-install.test.mjs:214` — Replace the sample list with a property test: for every printable ASCII character outside the shell-inert set [A-Za-z0-9@:._/+~-], assert that hookEntry(ORIGIN + c) throws. Then any loosening of ORIGIN_RE fails the test, whatever character it adds.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7714@1f6d2e7293792f9befe185d0b7cec3c540bc55dd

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
