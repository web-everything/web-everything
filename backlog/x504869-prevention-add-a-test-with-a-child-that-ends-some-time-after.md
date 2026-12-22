---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/judge-spawn.mjs", "we:scripts/lib/codex-judge-spawn.mjs", "we:scripts/lib/__tests__/judge-spawn-stop-children.test.mjs", "we:scripts/lib/__tests__/judge-spawn.test.mjs", "we:scripts/lib/__tests__/codex-judge-spawn.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Add a test with a child that ends some time after SIGTERM but inside the grace, asserting it neve… (from web-everything/web-everything#7926 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/judge-spawn.mjs:331` — Add a test with a child that ends some time after SIGTERM but inside the grace, asserting it never gets SIGKILL, plus one asserting SIGKILL is not sent before the grace elapses. As a class guard, run a mutation check on changed lines containing a timing constant.
2. `we:scripts/lib/judge-spawn.mjs:1104` — In that test, record whether the child is still in the process table inside the promise's own settle callback and assert it is gone at that moment. As a class guard, require each 'before/after/when' test name to be shown red by a mutation in the audit pass.
3. `we:scripts/lib/judge-spawn.mjs:305` — Extend 'a pid reused within the same second gets no signal' with a case where only the process group changes. As a class guard, use condition-level mutation on multi-part identity checks.
4. `we:scripts/lib/judge-spawn.mjs:278` — Add orphan cases for a subfolder, a sibling folder with the same prefix, and an `lsof` that throws with a valid partial stdout.
5. `we:scripts/lib/judge-spawn.mjs:331` — Treat a failed poll as 'still alive' and retry until the grace ends, then let the per-pid check decide on SIGKILL. Add a test where only the second listing throws and assert SIGKILL is still sent.
6. `we:scripts/lib/codex-judge-spawn.mjs:784` — Move the timeout-and-stop step into one shared helper used by all three spawners, and add a `check:standards` rule that flags a direct `child.kill('SIGKILL')` in a `*-judge-spawn.mjs` timeout handler.
7. `we:scripts/lib/__tests__/judge-spawn-stop-children.test.mjs:175` — Port the five reuse tests to the fixture process table without `io`, add one case each for a changed process group and for `unreadableStarts`, then delete the `combined === false` branch. As a gate, add a mutation check for signal-guard conditions that runs the named test file and fails when removing a condition reddens nothing.
8. `we:scripts/lib/__tests__/judge-spawn-stop-children.test.mjs:147` — Record whether process 501 is still in the table inside the promise's settle callback and assert it is gone at that moment. The same mutation check on `we:scripts/lib/judge-spawn.mjs` would catch this class, because removing the wait must redden a named test.
9. `we:scripts/lib/__tests__/judge-spawn-stop-children.test.mjs:188` — Consolidate the tests onto the production snapshot path and add a deterministic changed-process-group case to the required test suite, asserting that neither signal is sent.
10. `we:scripts/lib/judge-spawn.mjs` — Add a deterministic collision regression to the existing named test and require cleanup to establish a stronger process identity or withhold signals when identity is ambiguous.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7926@25d7a80a0ff487081f3cdc8af730a20f7441131f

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
