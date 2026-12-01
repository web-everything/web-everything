---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/codex-direct-task.test.mjs", "we:scripts/codex-direct-task.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Add a deterministic check:standards rule that takes every quoted test title in the prep's Accepta… (from web-everything/web-everything#7745 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/codex-direct-task.test.mjs:1050` — Add a deterministic check:standards rule that takes every quoted test title in the prep's Acceptance/Test plan and requires a matching `it(`/`it.each(` title in the scoped test files, so each RED and GREEN item maps to a real test before the PR opens.
2. `we:scripts/__tests__/codex-direct-task.test.mjs:1050` — The same Acceptance-title-to-test mapping gate in check:standards, run when the PR opens.
3. `we:scripts/codex-direct-task.mjs:766` — A review lens or lint that flags new guarantee wording in comments ('cannot', 'never', 'before re-raising') on a diff where no changed test touches that code path. Short of that, a test that measures time from signal to CLI exit with a gate that ignores SIGKILL-free exit, and asserts it stays under the close grace plus slack.
4. `we:scripts/codex-direct-task.mjs:782` — Add a unit test that cancels detachedGateExecFn while a fake child never emits 'exit', and assert the signal is re-raised within closeGraceMs. More generally, add a review rule: a comment of the form 'cannot/never ...' needs a test that names the guarded line.
5. `we:scripts/codex-direct-task.mjs` — Have the PR template or write-gate inline the prep card's Acceptance, Risks and Test plan sections in the PR body.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7745@33ff898cdd4080ee6e25aec14684e595030c85d2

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
