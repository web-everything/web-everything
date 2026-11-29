---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/xmq7453-check-first-live-main-reuse.md", "we:.github/workflows/ci.yml", "we:scripts/lib/protected-path-floor.mjs", "we:scripts/lib/__tests__/protected-path-floor.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add named live verification cases and a deterministic card-resolution check requiring queue/main… (from web-everything/web-everything#7453 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/xmq7453-check-first-live-main-reuse.md:14` — Add named live verification cases and a deterministic card-resolution check requiring queue/main run IDs, matching SHAs, observed job conclusions, summary receipts, and timing-refresh evidence.
2. `we:.github/workflows/ci.yml:125` — File a card: require the reused run's workflow definition to match the pushed sha's. For example, refuse reuse if .github/workflows changed on main in any commit since a point before the run's created_at, or have each run record a hash of the we:.github/workflows/ci.yml it executed and compare it. Add a hermetic test for the queued-behind-a-workflow-change case.
3. `we:scripts/lib/protected-path-floor.mjs:362` — Add a deterministic test that walks the static and dynamic relative imports of each CI skip-verdict producer and asserts that each one matches GUARD_FLOOR.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7453@dd6941ef7dde66ebb3c00ba5d7ca693e9ef5674a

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
