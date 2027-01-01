---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/merge-ai-prs.mjs", "we:scripts/merge-gate-check.mjs", "we:scripts/lib/__tests__/drain-api-reads.test.mjs", "we:scripts/lib/red-team-gate.mjs", "we:scripts/__tests__/merge-ai-prs.test.mjs", "we:scripts/__tests__/merge-gate-check.test.mjs", "we:scripts/lib/__tests__/red-team-gate.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a parameterized regression test asserting restoration of both an existing GH_REPO value and i… (from web-everything/web-everything#8318 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/merge-ai-prs.mjs:5066` — Add a parameterized regression test asserting restoration of both an existing GH_REPO value and its absence after successful and rejected passes; removing restoration must fail that test.
2. `we:scripts/merge-gate-check.mjs:295` — Add branch-specific tests asserting that every enqueueHold and readDisposition call receives the same strict policy object, and that a strict read failure prevents judgments.
3. `we:scripts/merge-gate-check.mjs:295` — Inject `enqueueHold` and `readDisposition` as spies in we:merge-gate-ci.test.mjs and assert that every call received the same policy object.
4. `we:scripts/merge-ai-prs.mjs:5070` — Add a parameterized test that calls `main()` with GH_REPO absent and with it set, for a pass that succeeds and one that throws, and asserts the original state afterwards.
5. `we:scripts/lib/__tests__/drain-api-reads.test.mjs:337` — A check:standards rule that refuses `vi.stubEnv(..., undefined)` while vitest is below the version that deletes the variable. In this test, delete process.env.GH_REPO for the unset case and restore it afterwards.
6. `we:scripts/lib/red-team-gate.mjs:325` — In strict mode, throw also when the platform preferences report a read error, with a test that uses a broken preferences file.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8318@6d99611b7dcde9111be4975c984174d8ce842004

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
