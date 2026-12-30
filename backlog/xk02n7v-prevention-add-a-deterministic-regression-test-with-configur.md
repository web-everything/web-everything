---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/codex-model-routing.mjs", "we:scripts/__tests__/codex-start-guard-variables.test.mjs", "we:scripts/lib/agent-launch.mjs", "we:scripts/lib/__tests__/codex-model-routing.test.mjs", "we:scripts/lib/__tests__/agent-launch.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic regression test with configured delegation and explicit operator overrides, a… (from web-everything/web-everything#8182 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/codex-model-routing.mjs:70` — Add a deterministic regression test with configured delegation and explicit operator overrides, asserting that delegated accounts are excluded.
2. `we:scripts/lib/codex-model-routing.mjs:71` — Extend the existing caller/child comparison test to run every sample value, including ones with extra accounts, and assert that the child's OPERATOR_LOGINS is a subset of the caller's and that OPERATOR_LOGINS_ENV_OVERRIDDEN is equal.
3. `we:scripts/__tests__/codex-start-guard-variables.test.mjs:74` — Walk the imports transitively in this test, with a reviewed list of names or modules that decide nothing. As a smaller step, add we:scripts/lib/lane-hold-io.mjs, we:scripts/conveyor/await-verify.mjs, we:scripts/lib/github-auth-policy.mjs and we:scripts/lib/github-app-identity.mjs to ALSO and place their names.
4. `we:scripts/lib/agent-launch.mjs:123` — Add a table-driven case to we:agent-launch.test.mjs that sets every CHECK_ENV_NAMES entry in the caller only and asserts exactly which names reach the child, then make the comment match the result.
5. `we:scripts/lib/codex-model-routing.mjs:70` — Add a deterministic authorization regression test covering explicit empty and nonempty operator overrides, with a control demonstrating delegation when no override is set.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8182@2bf2ffce272d00db008c034c5f1f4e5e5839c743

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
