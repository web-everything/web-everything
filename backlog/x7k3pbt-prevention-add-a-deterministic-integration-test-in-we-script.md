---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/review-copy.mjs", "we:scripts/__tests__/review-copy.test.mjs", "we:scripts/lib/judge-spawn.mjs", "we:scripts/lib/__tests__/judge-spawn.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a deterministic integration test in we:scripts/__tests__/review-copy.test.mjs that prunes the… (from web-everything/web-everything#7948 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/review-copy.mjs:78` — Add a deterministic integration test in we:scripts/__tests__/review-copy.test.mjs that prunes the lane's unreferenced head and verifies the reviewer can still read its commit and blobs.
2. `we:scripts/review-copy.mjs:96` — Extend the dirty-lane test in we:scripts/__tests__/review-copy.test.mjs to assert that repaired files count as written rather than retained block clones.
3. `we:scripts/__tests__/review-copy.test.mjs:109` — A lint or check:standards rule that refuses an argument-less `toThrow()` in tests of refusal guards, plus a fresh empty clone and the expected message for each bad argument.
4. `we:scripts/review-copy.mjs:94` — A mutation-row table for we:scripts/review-copy.mjs like the one PROBE_TREE_SCRIPT already has, where each `throw new Error` line must map to a named failing test.
5. `we:scripts/review-copy.mjs:90` — Add one test with a GIT_CONFIG_GLOBAL file that sets core.autocrlf=input, and one with a promisor or remote-only object that asserts no transport starts. Enforce both through the same mutation-row mapping.
6. `we:scripts/lib/judge-spawn.mjs:246` — A shared bounded reader for juror-writable paths (lstat isFile, size cap), a check:standards rule that refuses bare readFileSync on paths under probeDir, and a test line containing an escape sequence.
7. `we:scripts/review-copy.mjs:58` — Add a deterministic regression test whose clone callback preserves timestamps for one file and changes them for another in the same batch, asserting a non-null fallback reason and an IN FULL output line.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7948@a4f883675add4890214b2697bad7918f250f9f8e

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
