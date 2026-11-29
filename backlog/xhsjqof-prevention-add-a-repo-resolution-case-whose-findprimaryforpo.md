---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/lane-pool-repo-resolution.test.mjs", "we:docs/lane-pool-canonical-origin-spec.md", "we:scripts/__tests__/lane-pool-wrong-origin.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — Add a repo-resolution case whose findPrimaryForPool is a spy that returns a valid primary, then a… (from web-everything/web-everything#7650 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/lane-pool-repo-resolution.test.mjs:65` — Add a repo-resolution case whose `findPrimaryForPool` is a spy that returns a valid primary, then assert that `salvage-unpushed` from a lane still refuses and the spy is never called. More generally, a test of a 'never falls back' guarantee should make the fallback succeed if it were reached.
2. `we:docs/lane-pool-canonical-origin-spec.md:16` — Add the conflicting-authority case to the automated regression suite.
3. `we:docs/lane-pool-canonical-origin-spec.md:38` — Gate the guarantee with a multiple-stash regression and injected preservation failure before destructive operations.
4. `we:scripts/__tests__/lane-pool-wrong-origin.test.mjs:289` — Instrument lease-claim attempts in the fixture and make any attempt fail refusal tests.
5. `we:scripts/__tests__/lane-pool-wrong-origin.test.mjs:252` — Add a deterministic regression test with at least two distinct stash SHAs that asserts each is reachable on the canonical remote when stash clearing occurs and that the decoy remains unchanged.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7650@80b52489297b16bc5a45ba0574f957668e68fe4d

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
