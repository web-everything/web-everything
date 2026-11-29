---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/codex-direct-task.mjs", "we:scripts/readiness/heavy-admission.mjs", "we:scripts/__tests__/codex-direct-task.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — Add a launcher test that runs the real we:scripts/readiness/heavy-admission.mjs sandbox-preflight… (from web-everything/web-everything#7646 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/codex-direct-task.mjs:1222` — Add a launcher test that runs the real `we:scripts/readiness/heavy-admission.mjs sandbox-preflight` CLI as a child process from a symlinked temp checkout with LANE_POOL_ROOT unset, then feeds its output to validateSandboxPreflight with the launcher-computed root. Also normalize both roots with realpath, or pass the launcher's root to the probe explicitly.
2. `we:scripts/codex-direct-task.mjs:1458` — Add a named test in we:heavy-admission-sandbox-preflight.test.mjs where the second probe fails under enforce. It should assert the run rejects with heavy-queue-sandbox-unwritable, that the builder count stays at 1, and that the gate is not re-run.
3. `we:scripts/codex-direct-task.mjs:1184` — Use one redaction helper for every worker-output string placed in error messages or result records, for example a byte-length cap plus a hash instead of raw text, and add a standards rule that flags `JSON.stringify(run.stdout` or `stdout.slice(` inside thrown-error templates.
4. `we:scripts/readiness/heavy-admission.mjs:3324` — Add a deterministic test named 'sandbox-preflight CLI resolves default and overridden roots and emits protocol with matching exit status' in we:scripts/readiness/__tests__/heavy-admission-sandbox-preflight.test.mjs; assert the actual command's stdout, resolved root, and success/failure exit status.
5. `we:scripts/readiness/heavy-admission.mjs:3324` — Add the named CLI integration test to the required test gate, asserting the absolute environment-selected root, exact protocol output, and process exit status on both outcomes.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7646@03f82501e5fa703f0d03ab91ad85d2e9d656a841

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
