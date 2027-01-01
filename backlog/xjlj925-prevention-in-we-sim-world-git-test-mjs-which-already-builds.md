---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/__tests__/sim-environment.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — In we:sim-world-git.test.mjs, which already builds worlds and starts children with w.env, add an… (from web-everything/web-everything#8332 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/__tests__/sim-environment.test.mjs:103` — In we:sim-world-git.test.mjs, which already builds worlds and starts children with w.env, add an assertion that a child's os.userInfo().homedir equals w.env.HOME and that it has no WE_MERGE_OWNER_ variables. A check:standards rule could also flag tests that assert on the source text of a module they could run.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8332@b9dc7ec8dff4ea19a9307e95702e3fc247984658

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
