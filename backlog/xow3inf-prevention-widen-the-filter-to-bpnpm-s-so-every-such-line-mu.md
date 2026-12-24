---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/pnpm-workflows.test.mjs", "we:scripts/operations/__tests__/codex-delivery-provider-sandbox.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Widen the filter to /bpnpm(?:@|s|)/, so every such line must equal a known install line, and add… (from web-everything/web-everything#7963 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/pnpm-workflows.test.mjs:52` — Widen the filter to `/\bpnpm(?:@|\s|$)/`, so every such line must equal a known install line, and add a small negative table (`npx pnpm@latest install`, `corepack prepare pnpm@latest --activate`, `corepack enable pnpm`) run against the predicate. Also refuse `uses: pnpm/action-setup`.
2. `we:scripts/operations/__tests__/codex-delivery-provider-sandbox.test.mjs:66` — Make createLaneFixture refuse to start with a clear error when its root lies under TMPDIR or /private/var/folders, and place the live fixture under the real runner home. Then dispatch the proof once on main to record a green baseline.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7963@62481ad4a5cef412adacff0a0dc9a60c28bdccd0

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
