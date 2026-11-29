---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/codex-direct-task.mjs", "we:scripts/readiness/heavy-admission.mjs", "we:scripts/__tests__/codex-direct-task.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a named test, e.g. enforce repair-round preflight failure stops before repair builder and gat… (from web-everything/web-everything#7646 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/codex-direct-task.mjs:1462` — Add a named test, e.g. `enforce repair-round preflight failure stops before repair builder and gate`: fail only probe 2 and assert builders===1 and one gate call. As a review lens, every call site of a mode-gated refusal gets its own negative test.
2. `we:scripts/readiness/heavy-admission.mjs:3324` — Add a producer-to-validator test. It should spawn `node we:scripts/readiness/heavy-admission.mjs sandbox-preflight` with cwd set to a temp checkout and an explicit `LANE_POOL_ROOT`, once with the root grantable and once with it denied (for example, a read-only parent). Feed the real stdout and exit status into `validateSandboxPreflight` and assert success or the operation and code. For a deterministic gate, add a `check:standards` rule requiring each new `main()` subcommand literal to appear in a test that spawns the entry.
3. `we:scripts/codex-direct-task.mjs:1428` — Move `withCodexUsage` inside `runCodexDirectExec`, or add a standards rule that every `runCodexDirectExec(` call in `runCodexDirectTask` sits inside a `withCodexUsage(` wrapper. Add a test asserting one ledger append per spawned worker, probes included.
4. `we:scripts/codex-direct-task.mjs:1462` — Add a launcher-boundary test that fails only the second probe (`probes === 2`) under `enforce`. It should assert the run rejects with heavy-queue-sandbox-unwritable and that no second builder spawn happens. Separately, add a review lens rule: every call site of a fail-closed guard needs its own negative test, not just the first call site.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7646@ea094bad7a57834da8a9e2eadf9ad6c7b4f3415e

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
