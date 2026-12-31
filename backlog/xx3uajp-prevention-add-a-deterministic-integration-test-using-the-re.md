---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reconcile-pass.mjs", "we:scripts/operations/review-loop-cli.mjs", "we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:scripts/operations/review-extra-seats.mjs", "we:scripts/conveyor/__tests__/reconcile-pass.test.mjs", "we:scripts/operations/__tests__/review-loop-cli.test.mjs", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic integration test using the real attention store: repeated passes on one head… (from web-everything/web-everything#8223 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/reconcile-pass.mjs:1866` — Add a deterministic integration test using the real attention store: repeated passes on one head must retain one notification, while a new head may produce another.
2. `we:scripts/operations/review-loop-cli.mjs:2143` — Add a spawned-command case next to the one in we:follow-up-outbox.test.mjs: a stand-in gh answers with a stranger's account, then assert exit 1, 'not-our-request' on stderr, and no run record or AI seat. A general gate could require every program listed as a start to have one spawned test with a not-ours answer.
3. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1979` — Add one case to we:starts-ask-whose-request.test.mjs: smoke marker, sentinel number, stubbed Claude launcher and a history that forces the repeated-finding route, then assert that spawnBorrowed is never called.
4. `we:scripts/operations/review-extra-seats.mjs:2560` — A check:standards rule that finds every command entry point able to reach judgeSpawn or a seat launcher with a --pr input, and requires either a call to the owner helper or an entry in a short, reasoned exception list.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8223@d3224b014e6ff5fb64285db32b028bf6a4cac286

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
