---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/gate-ledger-window.mjs", "we:scripts/lib/daemon-host-owner-cache.mjs", "we:scripts/lib/__tests__/daemon-host-owner-cache.test.mjs", "we:scripts/operations/__tests__/daemon-host-gate.test.mjs", "we:scripts/operations/__tests__/gate-ledger-window.test.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Prevention — Derive the cap from the exported DEFAULT_GH_CALL_LOG_MAX_BYTES / resolveGhCallLogMaxBytes plus he… (from web-everything/web-everything#7865 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/gate-ledger-window.mjs:5` — Derive the cap from the exported DEFAULT_GH_CALL_LOG_MAX_BYTES / resolveGhCallLogMaxBytes plus headroom, and add a test asserting that the reader's cap is larger than the writer's rotation size.
2. `we:scripts/operations/gate-ledger-window.mjs:51` — Build the rotation fixture by calling rotateGhCallLogIfLarge and recordGhCallLogEntry from we:gh-throttle.mjs, so a schema mismatch turns the test red.
3. `we:scripts/lib/daemon-host-owner-cache.mjs:179` — Extend the ENOSPC/EACCES test table to fail each write step (lock write, lock sync, tmp write, link, cleanup) and assert a live result plus unhealthy state whenever no API request has been made.
4. `we:scripts/lib/daemon-host-owner-cache.mjs:210` — Add fault-injection tests for link, tmp unlink and cleanup unlink (ENOENT and EIO) asserting that the validated live result is returned, the cache is marked unhealthy, and exactly one transaction was made.
5. `we:scripts/lib/daemon-host-owner-cache.mjs:210` — Add a named test that publishes across about 300 windows and asserts that the directory entry count stays bounded and reads stay active.
6. `we:scripts/lib/daemon-host-owner-cache.mjs:225` — Add a named test that fails link after a good live read and asserts that the live reader was called exactly once.
7. `we:scripts/lib/daemon-host-owner-cache.mjs:210` — Add a named test in we:scripts/lib/__tests__/daemon-host-owner-cache.test.mjs, 'a concurrent leader removing the same expired file never discards a published result', and ignore ENOENT (or any GC error) after publication. A lint rule for post-commit cleanup that can throw into the commit's catch would cover the class.
8. `we:scripts/lib/__tests__/daemon-host-owner-cache.test.mjs:395` — Use fixtures that only the named guard rejects: a symlink to a valid 0600 entry, a real mkfifo with a time limit, and an fstat with a foreign uid. Assert the reason is unsafe-file or ELOOP. A per-condition mutation check on secureRead would enforce this.
9. `we:scripts/lib/daemon-host-owner-cache.mjs:225` — Add a named test that fails the .tmp open or the link after a successful live read and asserts exactly one live call and an owner-unreadable result.
10. `we:scripts/lib/daemon-host-owner-cache.mjs:210` — Add a named test that runs more than 11 windows and asserts that files older than window minus 10 are gone and the file count stays bounded.
11. `we:scripts/operations/gate-ledger-window.mjs:58` — Add a named test, 'a window whose END has not been witnessed fails for coverage', with the last record just before END and enough calls to satisfy --min.
12. `we:scripts/operations/__tests__/daemon-host-gate.test.mjs:1346` — Add a gate that extracts the quoted test names from a card's Test plan and fails when a title is missing from the named file without a recorded rename. Also assert the default grace value directly.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7865@2173cac72161f66dd95e7c82f14da391b1b17121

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
