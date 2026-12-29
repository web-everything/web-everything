---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/worker-wrapper.mjs", "we:scripts/lib/codex-model-routing.mjs", "we:scripts/operations/__tests__/worker-wrapper.test.mjs", "we:scripts/lib/__tests__/codex-model-routing.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — In codexExecArgv, refuse a caller -c/--config whose key is web_search or starts with mcp_servers,… (from web-everything/web-everything#8166 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/worker-wrapper.mjs:148` — In codexExecArgv, refuse a caller `-c`/`--config` whose key is `web_search` or starts with `mcp_servers`, and add a we:worker-wrapper.test.mjs case for each.
2. `we:scripts/lib/codex-model-routing.mjs:64` — Add a test that passes GIT_HARDENING_ENV through codexStartEnv and pins the intended result: either the pins are handed on as a fixed set, or they are left out on purpose and the we:codex-worker.mjs comment says so.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8166@527f0dea4e37cbf5a44cbb95e0febb8db2057452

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
