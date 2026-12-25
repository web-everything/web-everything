---
kind: story
size: 2
status: open
scope: ["we:scripts/readiness/heavy-admission.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, security-reachable-today] from web-everything/web-everything#7974 (head 144574bb0)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7974 (reviewed head `144574bb0f334b15e31a18a9cbf4009f6b4c65db`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/readiness/heavy-admission.mjs:1936` — (security, degraded) The claimed exception redaction protects ending rows but still exposes error messages in logs.
   - Scenario: Have remoteExec throw Object.assign(new Error('API_KEY=maple-river-secret'), {code:'ECONNRESET'}) before reporting a run ID. The ending row correctly records executor-error (ECONNRESET), but refuseLocal logs 'remote failed (API_KEY=maple-river-secret)'. The catch retains error.message in reason and passes it to the logger. Logs should use the same fixed-code redaction promised for rows.
   - Class: live-reproduced (basis: Reproduced through the actual exported runWithRemoteDecision using an injected throwing executor and in-memory filesystem and health ports. Captured logs contained the synthetic secret; the ending row was sanitized.)
   - Also class: security-reachable-today
   - Security class: security-reachable-today
   - Claude's re-check: demonstrated break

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
