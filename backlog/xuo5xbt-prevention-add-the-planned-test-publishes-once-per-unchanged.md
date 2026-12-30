---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reconcile-pass.mjs", "we:scripts/operations/review-loop-cli.mjs", "we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:scripts/operations/review-extra-seats.mjs", "we:scripts/conveyor/__tests__/reconcile-pass.test.mjs", "we:scripts/operations/__tests__/review-loop-cli.test.mjs", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add the planned test 'publishes once per unchanged head across reconciliation passes' in we:scrip… (from web-everything/web-everything#8223 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/reconcile-pass.mjs:1866` — Add the planned test 'publishes once per unchanged head across reconciliation passes' in we:scripts/operations/__tests__/starts-ask-whose-request.test.mjs, using the real publisher with isolated storage: two identical passes must retain one notification, and a changed head must produce a second; run it as a deterministic CI gate.
2. `we:scripts/operations/review-loop-cli.mjs:1247` — Check the owner on the output of parseOperationArgv (parsed.input / parsed.control.resume), or refuse repeated --pr, --repo and --resume. Add a test that runs both parsers on repeated flags and requires the same target.
3. `we:scripts/operations/review-loop-cli.mjs:2139` — Add a spawn test beside the one in we:follow-up-outbox.test.mjs whose stand-in gh returns another account. Require exit code 1, 'not-our-request' on stderr and no run record.
4. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1979` — Add a case to the smoke exception test in we:starts-ask-whose-request.test.mjs: marker set, sentinel number, stubbed spawnAgent and a `borrowed` route. Require the throw and that spawnBorrowed was never called.
5. `we:scripts/operations/review-extra-seats.mjs:2580` — A check:standards rule: every command file that reaches judgeSpawn, codexJudgeSpawn, antigravityJudgeSpawn or a session spawner for a --pr must call the shared owner check, or stand on a short exemption list with a reason.
6. `we:scripts/conveyor/reconcile-pass.mjs:1866` — Add a deterministic publication contract test that repeats the same PR/head and asserts one persisted notification.
7. `we:scripts/conveyor/reconcile-pass.mjs:2050` — Add a deterministic integration test running two passes against the same attention store and asserting one item for the same request and head; this guard remains to be filed.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8223@af57d1c0d7973fa666e3e9c61f0541864e761d42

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
