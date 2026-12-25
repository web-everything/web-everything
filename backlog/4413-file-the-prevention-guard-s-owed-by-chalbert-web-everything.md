---
bornAs: x56mcj7
kind: story
size: 3
parent: "4075"
status: closed
closedReason: wont-do
dateClosed: "2026-12-24"
scope: ["we:scripts/conveyor/__tests__/lease-reaper.test.mjs"]
dateOpened: "2026-09-28"
preparedDate: "2026-10-17"
preparedAgainstSha: "0ac57a4150ca02b1dbb7455f5b195ea268392d3b"
tags: []
---

# File the prevention guard(s) owed by chalbert/web-everything#2870's independent review

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval"). The approval owed a deterministic no-execution assertion in the session-axis opt-out test, currently at `we:scripts/conveyor/__tests__/lease-reaper.test.mjs:896`.

Idempotency key (do not edit): approval-prevention-key:chalbert/web-everything#2870@7911dc9462526db99e56d2ded8031fd37a6ff7fd

## Progress

- Rechecked against lane HEAD `0ac57a4150ca02b1dbb7455f5b195ea268392d3b`: the owed guard is not delivered. The opt-out test at `we:scripts/conveyor/__tests__/lease-reaper.test.mjs:896-901` still supplies an untracked throwing stub and asserts only null states and agents. This is source evidence, not an executed mutation result.
- Old premise/scope: the prior preparation located the listing at `we:scripts/operations/dispatch-lane-io.mjs:3385-3399` and session opt-out/read/catch at `we:scripts/conveyor/lease-reaper.mjs:1339-1347`, with a one-test-file scope. Corrected/current premise: the listing is now at `we:scripts/operations/dispatch-lane-io.mjs:3472-3486`, and the session opt-out/read/catch is at `we:scripts/conveyor/lease-reaper.mjs:1340-1348`. The opt-out and caught-error branches still return identical null/empty-map results, so the untracked throwing stub cannot distinguish them. The unchanged target test at `we:scripts/conveyor/__tests__/lease-reaper.test.mjs:896-901` confirms the owed guard is still missing. No production edit is warranted; the corrected scope remains the one existing matching test file, `we:scripts/conveyor/__tests__/lease-reaper.test.mjs`.
- Cache isolation remains necessary for deterministic mutation proof: `we:scripts/lib/claude-agents-cache.mjs:7-17` disables caching under tests by default, but an explicit positive TTL overrides that default; a fresh cache returns without calling exec at `we:scripts/lib/claude-agents-cache.mjs:25-28`. Set the TTL to zero and restore the prior environment exactly.
- Scope already names the matching existing test, `we:scripts/conveyor/__tests__/lease-reaper.test.mjs`; no production source change is planned. Production paths below are research and temporary mutation targets only. Old size: 3; retained size: 3. Effort basis: one file × approximately 15–25 changed lines around `we:scripts/conveyor/__tests__/lease-reaper.test.mjs:896-901` for the spy, three assertions, and environment save/restore, plus the queued before/after mutation proof. This is a story, so no `estimatedLoc` field is added. No dependency changes are proposed; no unresolved policy or design fork was found.
- The neighboring PR-axis follow-up test citations remain current: the throwing-stub tests are at `we:scripts/conveyor/__tests__/lease-reaper.test.mjs:1072-1079`, with their REST-backed opt-out/read/catch at `we:scripts/conveyor/lease-reaper.mjs:1279-1300`.
- Preparation edits only this card. Tests and mutation proof are delivery work specified below, not results claimed here; the probation runner owns preparation checks, stamping, and the parked independent review. Existing preparation metadata is left unchanged for that runner.

## Done when

1. **Must 1:** The opt-out test retains null `states` and `agents`, asserts an empty `pidAlive` Map and zero exec calls, with the cache explicitly disabled and the prior environment restored even on assertion failure.
2. **Must 2:** Queued mutation proof records original-test green, strengthened-test red specifically on the no-call assertion, and restored-source green. The full matching test file and standards check pass through the host heavy-run queue. The delivered implementation diff contains only the intended test changes, with no production mutation.

## Design

Strengthen the existing test at `we:scripts/conveyor/__tests__/lease-reaper.test.mjs:896-901`; `vi` is already imported at `we:scripts/conveyor/__tests__/lease-reaper.test.mjs:21`. Wrap the existing throwing implementation in `vi.fn(() => { throw new Error('must not be called'); })`. Preserve its failure behavior: if the opt-out return is removed, the call is recorded before the exception is caught. Retain both null assertions, add `expect(result.pidAlive).toBeInstanceOf(Map)` plus `expect(result.pidAlive.size).toBe(0)`, and add `expect(exec).not.toHaveBeenCalled()`.

Within this test, save the prior `process.env.WE_CLAUDE_AGENTS_CACHE_TTL_MS`, set it to `'0'`, and restore its exact prior value in `finally` (delete the key if originally absent). The listing helper at `we:scripts/operations/dispatch-lane-io.mjs:3472-3486` forwards the default process environment to the cache. This bypasses cache reads and writes via `we:scripts/lib/claude-agents-cache.mjs:16-17`, including hosts with an explicit positive TTL. Keep the environment setup local to this synchronous test, with the invocation and all assertions inside the `try` protected by `finally`; no suite-wide environment mutation or new helper is needed. Keep this case non-concurrent: the environment override is process-global, and the current test uses synchronous `it`, not `it.concurrent`, at `we:scripts/conveyor/__tests__/lease-reaper.test.mjs:896`.

The existing seam is `fetchSessionSignals(flags, { exec })` at `we:scripts/conveyor/lease-reaper.mjs:1340`: passing `{ 'no-check-sessions': true }` must return `{ states: null, pidAlive: new Map(), agents: null }` without invoking exec. No API, runtime behavior, consumers, or data migration change. Ship the test and its isolation together as one small change; sibling PR-axis guards remain follow-up work.

## MVP

1. **Must 1:** Add local cache isolation, the throwing spy, and the empty-map/zero-call assertions to the single session opt-out test in `we:scripts/conveyor/__tests__/lease-reaper.test.mjs:896-901`.
2. **Must 2:** Execute the Proof plan, restore only temporary proof changes, and capture command exit statuses plus the relevant test output for independent review. Then run the full test file and standards check through the queue.

## Test plan

- Focus the test in `we:scripts/conveyor/__tests__/lease-reaper.test.mjs` with the name filter `no-check-sessions disables`. Assert both result compatibility and the absence of execution, without real subprocess calls.
- Validate the mutation's failure comes from the exec-call assertion, not an import, environment, or unrelated test failure. Retaining the throwing spy makes the caught-error result identical to the opt-out result, isolating the missing guard as the reason for red.
- Repeat the strengthened focused mutation check with an inherited positive `WE_CLAUDE_AGENTS_CACHE_TTL_MS=20000`: the test-local zero must still force a recorded call and the intended red assertion. This exercises the explicitly enabled host-cache configuration; inspect the local zero assignment and `finally` restoration as well, since a cold cache alone cannot prove the override.
- Run the complete `we:scripts/conveyor/__tests__/lease-reaper.test.mjs` after restoring the source. Its adjacent failed-listing, interactive-only-listing, and malformed-listing cases must remain green.
- All test and standards invocations use `we:scripts/readiness/heavy-admission.mjs` with `run --`. From the WE checkout, pass `npx vitest run` the repository-relative form of `we:scripts/conveyor/__tests__/lease-reaper.test.mjs`, optionally followed by `-t "no-check-sessions disables"`. Set `WE_CLAUDE_AGENTS_CACHE_TTL_MS=0` on full-file runs too, since the neighboring listing tests do not locally override a positive host TTL; pass `npm run check:standards` for the standards gate. Strip the documentation-only `we:` prefix when passing filesystem arguments.

## Proof plan

1. Before implementation, preserve the exact contents of `we:scripts/conveyor/lease-reaper.mjs` and the target test. Set `WE_CLAUDE_AGENTS_CACHE_TTL_MS=0` for baseline and original-test mutation commands so the original test also bypasses host cache state; the explicit positive-TTL check below exercises the strengthened test’s local override. Run the original focused test through the queue for baseline green.
2. Temporarily remove only the `flags['no-check-sessions']` early return at `we:scripts/conveyor/lease-reaper.mjs:1341`. Run the original focused test through the queue: expected green despite the exec attempt, demonstrating the gap. If that expectation fails, investigate before claiming proof.
3. Apply Must 1 to the test with the same source mutation present. Run the focused test through the queue: expected red on `expect(exec).not.toHaveBeenCalled()`, reporting exactly one recorded call to `claude` with `['agents', '--json', '--all']`. The throw occurs before parsing or the later process scan at `we:scripts/conveyor/lease-reaper.mjs:1353`, so extra calls would require investigation. The null/empty-result assertions should still pass because the spy throws into the catch. Repeat this strengthened mutated run with inherited `WE_CLAUDE_AGENTS_CACHE_TTL_MS=20000`; expect the same no-call assertion failure, exercising the positive-TTL configuration alongside inspection of the local override.
4. Restore only the saved source line/content, preserving any unrelated lane edits; do not use a blanket checkout. Rerun the strengthened focused test, then the full matching file and standards check through the queue: expected green. Also run the restored strengthened focused test with inherited `WE_CLAUDE_AGENTS_CACHE_TTL_MS=20000`; expect green. Confirm the production file has no residual mutation and the delivered test change retains cache cleanup.
5. Record actual commands, exit statuses, and the assertion failure in delivery evidence. The independent reviewer must confirm the red failure is the intended regression gate. No proof run is claimed by this preparation.

## Follow-ups

- Separate work may strengthen the analogous throwing-stub tests at `we:scripts/conveyor/__tests__/lease-reaper.test.mjs:1072-1079`. Their current production path is REST-backed: `we:scripts/conveyor/lease-reaper.mjs:1279-1300` invokes `ghRestGetPaged` inside a catch. Recheck that path's cache/transport isolation before adopting a spy; the older direct-call assumption is stale.
- A broader lint rule for throwing no-call stubs would require its own scope and false-positive analysis. It is not necessary for this single owed guard.

## Closed 2026-12-24 (backlog review)

Added test for an opt-out flag on delivery cleanup code; no observed fault.
