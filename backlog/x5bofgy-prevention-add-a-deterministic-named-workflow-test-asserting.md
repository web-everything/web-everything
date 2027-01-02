---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/ci.yml", "we:scripts/ci/crash-rerun.mjs", "we:scripts/ci/__tests__/crash-rerun.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a deterministic named workflow test asserting the unit and soak job timeout values alongside… (from web-everything/web-everything#8369 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/ci.yml:289` — Add a deterministic named workflow test asserting the unit and soak job timeout values alongside their per-run limits.
2. `we:scripts/ci/crash-rerun.mjs:96` — Add deterministic boundary tests for oversized logs and reports that assert the helper declines retry and does not read oversized contents.
3. `we:scripts/ci/crash-rerun.mjs:57` — Match every fatal header (`# Fatal ` and `FATAL ERROR: `) in nodeCrashed and workerLost, and add both as rows, before and after the crash, to the table `exit 133 with %s stays red` in we:crash-rerun.test.mjs.
4. `we:scripts/ci/crash-rerun.mjs:59` — Add a row with FULFILLED whose header is replaced by `# Fatal error` and expect null, or drop the line as redundant. For the class: a mutation run over changed lines in scripts/ci guard scripts.
5. `we:scripts/ci/crash-rerun.mjs:98` — Add a case with a sparse log file just over the limit (truncateSync) that expects exit 0 and the `could not be read` line. For the class: a check:standards rule that a MAX_*BYTES constant in scripts/ci is referenced by a test.
6. `we:.github/workflows/ci.yml:289` — In we:ci-shard-timeout-headroom.test.mjs, assert that the test-shard and soak-shard limits hold two observed worst runs plus setup.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8369@887297aa1b14bf5b87b51ad946f3426465dc5d05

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
