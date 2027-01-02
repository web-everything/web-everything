---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/card-queue-check.test.mjs", "we:scripts/lib/card-queue-check.mjs", "we:scripts/operations/land-prevention-card.mjs", "we:scripts/ci/__tests__/crash-rerun.test.mjs", "we:scripts/operations/__tests__/land-prevention-card.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a deterministic filesystem-spy test asserting that the oversized card's contents are never re… (from web-everything/web-everything#8378 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/card-queue-check.test.mjs:104` — Add a deterministic filesystem-spy test asserting that the oversized card's contents are never read, and run it in the existing test gate.
2. `we:scripts/lib/card-queue-check.mjs:93` — Add a case to we:scripts/lib/__tests__/card-queue-check.test.mjs: a card whose rule is `unbounded-continuation-<field>`, asserting that the reason and the job output do not hold the field name. For the class: a test that runs one sample per possible rule family through `cardQueueFinding` and compares the reason with a fixed list of sentences.
3. `we:scripts/operations/land-prevention-card.mjs:473` — Give the existing spool test an entry whose file name holds a made-up token, and assert that the output does not contain it.
4. `we:scripts/ci/__tests__/crash-rerun.test.mjs:157` — A check that runs a PR's new tests against the base sources and lists those that pass there, so the description can name them as controls.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8378@b1f3b0e1af0a904dbef5a125b39781aa9dbac59c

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
