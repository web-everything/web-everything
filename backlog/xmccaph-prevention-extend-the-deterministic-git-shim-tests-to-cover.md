---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/lane-repair-tracking-refs.test.mjs", "we:scripts/lib/lane-pool-salvage-push.mjs", "we:scripts/lib/lane-repair.mjs", "we:scripts/lib/__tests__/lane-pool-salvage-push.test.mjs", "we:scripts/lib/__tests__/lane-repair.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Extend the deterministic Git-shim tests to cover unsuccessful commands with otherwise valid outpu… (from web-everything/web-everything#7959 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/lane-repair-tracking-refs.test.mjs` — Extend the deterministic Git-shim tests to cover unsuccessful commands with otherwise valid output and malformed output for both earlier probes; assert probeFailed and unchanged refs, and include these cases in the existing test gate.
2. `we:scripts/lib/lane-pool-salvage-push.mjs:237` — Read remoteHeadEntries() into a variable before calling refuseTrackingSymrefs. Add a named test that swaps the link in during ls-remote and expects refs/heads/ to be unchanged.
3. `we:scripts/lib/lane-repair.mjs:88` — Add a test that plants a reference-transaction hook in the lane and asserts it never runs during healTrackingRefs. More durable: a check:standards rule that any spawn of git in we:scripts/lib/lane-repair.mjs must build its env with laneGitHardeningEnv.
4. `we:scripts/lib/lane-pool-salvage-push.mjs:234` — Add a case where the refusal comes from checkTransportConfig with text such as 'not a git repository' while the lane has a real hole and no symbolic ref. Assert zero listings and no deleted ref.
5. `we:scripts/lib/lane-repair.mjs:173` — Make the last duplicate entry carry the lane ref's real hash, so only the duplicate check keeps the ref. Add a case that turns the ref symbolic after the probe, using the log callback as the existing 'moved' test does.
6. `we:scripts/lib/lane-repair.mjs:31` — Add the named preservation regression test to the automated suite.
7. `we:scripts/lib/lane-pool-salvage-push.mjs:256` — Add a deterministic regression test capturing both fetch refspecs and asserting distinct private namespaces, plus cleanup after completion.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7959@c1722d4ff3a8f2e9376a4c9ec92a6d1a8729b5ad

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
