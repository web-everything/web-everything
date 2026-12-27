---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/lane-pool-refresh-heal.test.mjs", "we:scripts/lane-pool.mjs", "we:scripts/lib/lane-git-hardening.mjs", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/lib/__tests__/lane-git-hardening.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add a deterministic parameterized regression test with installation enabled, observing installer… (from web-everything/web-everything#8132 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/lane-pool-refresh-heal.test.mjs` — Add a deterministic parameterized regression test with installation enabled, observing installer calls and environment-file changes directly; assert neither occurs for skipped/refused lanes and both occur for an eligible lane.
2. `we:scripts/__tests__/lane-pool-refresh-heal.test.mjs:18` — Add refresh and provision cases without --no-install and with a stub npm on PATH. Assert that the stub never ran and that .env.local and core.hooksPath are unchanged for a leased and a refused lane.
3. `we:scripts/lane-pool.mjs:2770` — Remove the half, or add a case with a git shim that adds core.excludesFile between the two listings.
4. `we:scripts/lib/lane-git-hardening.mjs:371` — Derive the refusal list from RISKY_LANE_CONFIG_RE minus an explicit list of harmless keys, with a table test that every risky key is either refused or listed as harmless.
5. `we:scripts/lane-pool.mjs:1812` — Hold the lease mutation lock, or a short own claim, across the last check and the reset. Add a test in which a git shim writes a lease during the snapshot and the lane is kept.
6. `we:scripts/__tests__/lane-pool-refresh-heal.test.mjs` — Add a deterministic parameterized test with installation enabled and an observable installer stub, asserting zero installer calls for skipped or refused lanes and an installer call for an eligible lane; include it in the required test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8132@12797ee67d5575213cae407c681245c5de284552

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
