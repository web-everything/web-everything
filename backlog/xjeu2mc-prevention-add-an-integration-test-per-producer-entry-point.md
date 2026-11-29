---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/daemon-rebuild.mjs", "we:scripts/lib/rebuild-smoke-trace.mjs", "we:scripts/lib/__tests__/daemon-rebuild.test.mjs", "we:scripts/lib/__tests__/rebuild-smoke-trace.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add an integration test per producer entry point (reconcile-pass CLI, daemon-rebuild CLI, the emb… (from web-everything/web-everything#7644 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/daemon-rebuild.mjs:168` — Add an integration test per producer entry point (reconcile-pass CLI, daemon-rebuild CLI, the embedded dispatch script). Each should spawn the real entry under `traceEnv` with an fd-3 observer and assert one clean `trace-end` (and for daemon-rebuild, the `phase-start build-and-smoke`). Separately, file a review-lens/check:standards rule: every module that calls `traceFromEnv` at a CLI entry has a test that asserts its terminal record.
2. `we:scripts/lib/rebuild-smoke-trace.mjs:240` — Add one collector case in we:rebuild-smoke-trace.test.mjs: first record with `monoMs > now()` asserts `reason: 'unaligned-monotonic-clock'`. Separately, file a review lens: every two-sided bound in published protocol prose gets one test per side.
3. `we:scripts/lib/rebuild-smoke-trace.mjs` — Add the named table-driven rejection test to the required test suite, explicitly including the absent-context default.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7644@8b0e7c5d6581bc97bcafa1850761d496b682e739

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
