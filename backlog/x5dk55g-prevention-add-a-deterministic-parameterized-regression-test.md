---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/lane-salvage.mjs", "we:scripts/lib/__tests__/lane-salvage-failure.test.mjs", "we:scripts/lib/__tests__/lane-salvage.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic parameterized regression test that changes only litter or nested-repository b… (from web-everything/web-everything#7995 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/lane-salvage.mjs:784` — Add a deterministic parameterized regression test that changes only litter or nested-repository bytes between identical injected copy failures and asserts a second salvage-failed event; capture this guard in the backlog.
2. `we:scripts/lib/__tests__/lane-salvage-failure.test.mjs` — Add a deterministic failure-injection test that captures refs after creation, fails a later save step, and asserts every captured ref still resolves to the same commit; capture this guard in the backlog.
3. `we:scripts/lib/__tests__/lane-salvage-failure.test.mjs:240` — Put a file named like the lane's own, such as `lane-5.bundle`, in the replacement folder and in the link target, and assert that it survives. For the whole class, file a mutation gate over the delete paths in we:scripts/lib/lane-salvage.mjs that removes each early-return guard in turn and requires a named test to fail.
4. `we:scripts/lib/__tests__/lane-salvage-failure.test.mjs` — Extend the injected-failure tests with deterministic assertions that refs written before failure still resolve to the same commits afterward.
5. `we:scripts/lib/lane-salvage.mjs` — Add parameterized regression tests covering failure deduplication after changes to each saved content category, including nested repositories and litter.
6. `we:scripts/lib/lane-salvage.mjs` — Add a deterministic fault-injection test combining a patch-write failure with a closeSync failure.
7. `we:scripts/lib/__tests__/lane-salvage-failure.test.mjs` — Extend the parameterized failure suite with a deterministic assertion that every pre-existing salvage ref retains its original object ID.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7995@05fd5efeedaf8a916f1e70d8f0671925fc32047b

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
