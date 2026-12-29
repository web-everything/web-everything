---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/codex-model-routing.mjs", "we:scripts/codex-direct-task.mjs", "we:scripts/lib/__tests__/codex-model-routing.test.mjs", "we:scripts/__tests__/codex-direct-task.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic check that fails when the Codex config used for these runs has any mcp_server… (from web-everything/web-everything#8158 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/codex-model-routing.mjs:34` — Add a deterministic check that fails when the Codex config used for these runs has any `mcp_servers` entry, or start the runs with `--ignore-user-config`. Pin it with a test that sets up a made-up MCP server and asserts that it is never started.
2. `we:scripts/codex-direct-task.mjs:1157` — Give the direct start an environment allowlist like the judge's, with a test that passes made-up GH_TOKEN and *_API_KEY values and asserts that the child does not receive them.
3. `we:scripts/lib/codex-model-routing.mjs:32` — Add a deterministic compatibility gate against the supported Codex CLI that checks valid startup with the shared switches and rejection of an unknown setting.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8158@030923905fcdcdaa486201eb1834df777a32d60b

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
