---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-red-team-on-skip.mjs", "we:scripts/operations/__tests__/review-job-red-team-only.test.mjs", "we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a sealedBreaks case to the dead-pass table in we:scripts/operations/__tests__/review-job-red-… (from web-everything/web-everything#8009 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-red-team-on-skip.mjs:931` — Add a `sealedBreaks` case to the dead-pass table in we:scripts/operations/__tests__/review-job-red-team-only.test.mjs, passing a real `readSeal`, and assert no dispatch plus `escalate: true`. As a class guard, file a mutation gate that requires each new boolean guard in the red-team planner to redden at least one named test.
2. `we:scripts/lib/review-red-team-on-skip.mjs:185` — Add a `planRedTeamRecovery` unit case with a dead writer and `newest.operatorClearedHead` set but no live clearance, and assert `newest review does not owe a pass`. The same planner mutation gate would catch the class.
3. `we:scripts/operations/__tests__/review-job-red-team-only.test.mjs` — Add a deterministic assertion to the named parameterized test that 'running after a completed seat' dispatches and invokes the runner with redTeamMode 'resume'; use a mode-sensitive fixture that counts fresh seat executions and asserts zero during recovery.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8009@baa568b059a387af6d7614dbd02d9eb9be2fa60f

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
