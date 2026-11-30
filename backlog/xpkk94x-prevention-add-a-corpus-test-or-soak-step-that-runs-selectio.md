---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/needs-git-route.mjs", "we:scripts/readiness/forge-slot-markers.mjs", "we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/__tests__/needs-git-route.test.mjs", "we:scripts/readiness/__tests__/forge-slot-markers.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a corpus test or soak step that runs selectionUnproven over the repo's own test files and fai… (from web-everything/web-everything#7691 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/needs-git-route.mjs:185` — Add a corpus test or soak step that runs selectionUnproven over the repo's own test files and fails if the unproven fraction goes above a budget. Add a needs-git-route unit case where an import statement inside a string literal must not create an edge.
2. `we:scripts/readiness/forge-slot-markers.mjs:405` — Change the retired reaper's held push to `marker.host === host || marker.unreadable`. In the 'other host' test case, assert that no stuck event is raised for the retired reaper.
3. `we:scripts/readiness/heavy-admission.mjs:1444` — Make the retired roster injectable, or test the lookup as a pure helper. Add a case where an entry with distinctMachine false or missing gets the normal telemetry and finisher path.
4. `we:scripts/readiness/forge-slot-markers.mjs:387` — Add one keep-case per conjunct of retirementProvesFinished and of the prove callback to the it.each table: 'now before decommission', and 'same inode with rewritten owner/pid/at' (rewrite in place, mtime restored).
5. `we:scripts/readiness/forge-slot-markers.mjs:418` — Add a fixture that keeps the same inode and mtime but rewrites the tomb's owner or run, or rewrites the sidecar `.run` binding, between scan and claim. Assert that the slot is retained. More broadly, add a review-lens rule: every new guard predicate in the marker reaper needs a mutation-reddening test.
6. `we:scripts/readiness/needs-git-route.mjs:126` — In the real-fixture test, inject or spy on the fs read and assert that readFileSync is not called, or that no bytes are read, for a file over MAX_BYTES. More broadly, add a review-lens rule that bounded-read tests must assert on the bytes read or the read range, not just the verdict.
7. `we:scripts/readiness/needs-git-route.mjs` — Add compact import and re-export cases to the parameterized transitive-scanning tests, enforced by the unit-test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7691@91d00e347b85270014aceb2c385e732182ea2e5a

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
