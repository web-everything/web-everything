---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/codex-direct-task.mjs", "we:scripts/__tests__/codex-direct-task-sibling-queue.test.mjs", "we:scripts/codex-shims/_guard.sh", "we:scripts/__tests__/codex-direct-task.test.mjs"]
dateOpened: "2026-12-19"
tags: []
---

# Prevention — Add a runCodexDirectExec test using the existing fake-spawn harness. Point dir at a fixture with… (from web-everything/web-everything#7875 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/codex-direct-task.mjs:1146` — Add a runCodexDirectExec test using the existing fake-spawn harness. Point `dir` at a fixture with no we:scripts/readiness/heavy-admission.mjs and assert that the captured stdin prompt contains the tool checkout's absolute CLI path. More generally, a review lens should flag any new option threaded through an orchestrator call site that only unit tests of the callee cover.
2. `we:scripts/__tests__/codex-direct-task-sibling-queue.test.mjs:1` — Make the review-bundle builder inline the referenced prep doc's Acceptance, Risks and Test plan sections, or fail when a PR body names a prep file the bundle does not contain.
3. `we:scripts/codex-direct-task.mjs:267` — Add a deterministic regression test that generates both recommendations with a tool path containing spaces and verifies that shell execution passes the complete CLI path as one argument.
4. `we:scripts/codex-direct-task.mjs:1146` — Add a runCodexDirectExec-level test that uses a fixture dir without we:scripts/readiness/heavy-admission.mjs and asserts that the stdin prompt given to the spawn stub contains the absolute tool CLI. More generally, a review lens or Test plan rule: when a pure seam gets a new parameter, at least one test must go through the real caller.
5. `we:scripts/codex-direct-task.mjs:59` — Doc note or review lens: when a function named in a 'PURE' list gains a default I/O dependency (an existsFn/execFn defaulting to a real fs/child_process call), update the list or say so. A lint for this is not worth building.
6. `we:scripts/codex-shims/_guard.sh:22` — Shell-quote computed paths in operator- and agent-facing command suggestions: single-quote the value in the prompt builder, and use "${WE_HEAVY_ADMISSION_CLI:-…}" in the echo. Add a test case with a space in the tool path.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7875@273361272129a60bbf022737926dfd8ea3faf56e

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
