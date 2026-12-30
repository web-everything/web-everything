---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/codex-direct-task.mjs", "we:scripts/codex-direct-shims/git", "we:scripts/__tests__/codex-direct-task.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a test that every start which sets shell_environment_policy.set.PATH to a shim folder also ca… (from web-everything/web-everything#8199 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/codex-direct-task.mjs:367` — Add a test that every start which sets `shell_environment_policy.set.PATH` to a shim folder also carries `allow_login_shell=false` and `features.shell_snapshot=false`, plus a test that resolves `we:scripts/codex-direct-shims/git` through the shell form those arguments allow, as we:agent-launch.test.mjs does for gh and npm.
2. `we:scripts/codex-direct-shims/git:10` — Have the test read the value-taking options from the shim's `case` line and generate one `<option> <value> push` refusal row for each, so an entry cannot be untested.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8199@6669ef1fa37819322f504693b5d6bbb85647adbf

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
