---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/antigravity-judge-spawn.mjs", "we:scripts/operations/review-job.mjs", "we:scripts/lib/codex-usage-ledger.mjs", "we:scripts/gemini-direct-task.mjs", "we:scripts/lib/__tests__/antigravity-judge-spawn.test.mjs", "we:scripts/operations/__tests__/review-job.test.mjs", "we:scripts/lib/__tests__/codex-usage-ledger.test.mjs", "we:scripts/__tests__/gemini-direct-task.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add deterministic tests exercising both default-selection branches and asserting exactly one pers… (from web-everything/web-everything#8144 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/antigravity-judge-spawn.mjs:650` — Add deterministic tests exercising both default-selection branches and asserting exactly one persisted row for a production launch and none for an injected launch.
2. `we:scripts/operations/review-job.mjs:2364` — Add a deterministic paired-run test varying attribution while asserting identical review inputs, settings, decisions, and exit status, with differences confined to attribution records.
3. `we:scripts/lib/antigravity-judge-spawn.mjs:651` — Add one test per starter that runs a stub executable through the real spawn, with WE_AGY_USAGE_LEDGER set to a temp file, and asserts exactly one row; add one with an injected spawn that asserts none. For the class: a check:standards rule that an injectable effect defaulting on `spawnFn === nodeSpawn` needs a test that omits the injection.
4. `we:scripts/lib/codex-usage-ledger.mjs:330` — Add a named test that calls `withCodexUsage` with a snapshot returning another repository and BAGGAGE naming change and repo, and asserts the handed pair in the written row. A changed-line mutation gate over scripts/lib would catch the class.
5. `we:scripts/gemini-direct-task.mjs:458` — Add a test that sends SIGTERM to a starter running a stub agy and asserts one row, then write the row in `onSignal` before re-raising; otherwise narrow the comment to launches that settle.
6. `we:scripts/gemini-direct-task.mjs:720` — Assert the second argument of `recordUsage` in the existing judge test, and add a test that runs the CLI with --help through a symlink. A changed-line mutation gate would catch the class.
7. `we:scripts/gemini-direct-task.mjs:427` — Add deterministic launcher tests covering omitted recordUsage with both default and injected spawn functions; require them in the existing test gate.
8. `we:scripts/operations/review-job.mjs:2364` — Add a deterministic invariance test comparing review inputs and decisions with attribution absent and changed, and include it in the existing test gate.
9. `we:scripts/lib/antigravity-judge-spawn.mjs:651` — Add deterministic tests for both default-selection branches in each starter, mocking the production writer and asserting its invocation count; run them in the existing test gate.
10. `we:scripts/operations/review-job.mjs:2364` — Add a deterministic paired-run test using identical review inputs with and without attribution, asserting identical prompts, limits, seat choices, verdicts, and exit codes while checking the expected record differences.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8144@61bb3e38e33b4b2b0ec75f130a6ea6602aa3a3e0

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
