---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/install-scheduled-sweeps.mjs", "we:scripts/operations/__tests__/install-scheduled-sweeps.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Prevention — Add a non-root test case with the LaunchAgents directory at mode 0o300 asserting exit 2 and empty… (from web-everything/web-everything#7858 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/install-scheduled-sweeps.mjs:26` — Add a non-root test case with the LaunchAgents directory at mode 0o300 asserting exit 2 and empty stdout; a general gate would be mutation testing on changed CLI guard lines.
2. `we:scripts/operations/install-scheduled-sweeps.mjs:25` — Add a test with the directory at 0o111 (traversable but not listable) that expects exit 2 and no stdout. More generally, add a review lens or write-gate rule: every guard that carries a 'distinguishes/fails closed' comment needs a test fixture where that guard alone decides the outcome.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7858@288d9410153e007ae583676e813ad49c7f48909e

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
