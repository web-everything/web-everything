---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/launcher-push-guard.mjs", "we:scripts/codex-direct-task.mjs", "we:scripts/codex-direct-shims/git", "we:scripts/lib/__tests__/launcher-push-guard.test.mjs", "we:scripts/__tests__/codex-direct-task.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add 'refuses an unreadable lease before starting anything' to we:scripts/operations/__tests__/del… (from web-everything/web-everything#8211 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/launcher-push-guard.mjs:17` — Add 'refuses an unreadable lease before starting anything' to we:scripts/operations/__tests__/deliver-item-wrapper-own-git.test.mjs, deterministically induce a lease-read failure, and assert the refusal result and zero runner calls; run it in CI.
2. `we:scripts/codex-direct-task.mjs:275` — Add 'refuses an executable but unreadable shim before starting Codex' to we:scripts/__tests__/codex-direct-task-push-refusal.test.mjs, using a deterministic permission-sensitive mock and asserting no spawn or log creation; run it in CI.
3. `we:scripts/lib/launcher-push-guard.mjs:17` — Add a named case to both launcher push test files that writes invalid JSON to the lease file and expects a refusal with nothing pushed or started. For the class: a mutation gate on guard modules (scripts/lib/*-guard.mjs, scripts/guard-*.mjs) that flips each fail-closed catch and requires a red test.
4. `we:scripts/codex-direct-shims/git:25` — Make the test read the `skip=1` option lists out of the shim file and generate one refusal case per option, so an option cannot be listed without a test; compare the list with the value-taking options that `we:scripts/codex-direct-shims/git subtree -h` prints.
5. `we:scripts/lib/launcher-push-guard.mjs:17` — Add the named deterministic failure-injection test to the CI suite, making the unreadable-lease guarantee executable.
6. `we:scripts/codex-direct-task.mjs:275` — Add the named permission-mask assertion to the CI suite so removing either required permission fails deterministically.
7. `we:scripts/lib/launcher-push-guard.mjs:17` — Add a deterministic regression test that makes readPushLease throw and asserts refusal before any push; require that removing leaseReadError propagation makes that named test fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8211@fe62657a8e543fb576460848cb71c5481d7c48d5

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
