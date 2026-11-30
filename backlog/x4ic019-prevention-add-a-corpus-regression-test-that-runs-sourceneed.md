---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/needs-git-route.mjs", "we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/forge-slot-markers.mjs", "we:scripts/readiness/__tests__/needs-git-route.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs", "we:scripts/readiness/__tests__/forge-slot-markers.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a corpus regression test that runs sourceNeedsGit over the repo's own test files and compares… (from web-everything/web-everything#7691 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/needs-git-route.mjs:13` — Add a corpus regression test that runs sourceNeedsGit over the repo's own test files and compares the result with a checked-in allowlist of git-needing files. Any unexplained change to local routing then fails CI. Alternatively, when the lexer is uncertain in non-proof mode, still drop definite // and /* comments.
2. `we:scripts/readiness/needs-git-route.mjs:152` — Split the case: give one fixture only an existing extensionless file (exact 'x' present and pure, 'we:x.mjs' using git) and assert unproven plus reads not containing 'x'. Longer term, a mutation-testing lens (e.g. Stryker on scripts/readiness) for comment-stated guarantees.
3. `we:scripts/readiness/heavy-admission.mjs:1444` — Add a heavy-admission-remote case that injects or mocks a roster entry with distinctMachine:false and asserts createMarkerReaper receives no `retired` and finishRun is wired.
4. `we:scripts/readiness/heavy-admission.mjs:1444` — Make the retired roster injectable into runWithRemoteDecision, or pull the lookup out into a pure helper. Then add a `retirement requires distinctMachine === true` case to we:heavy-admission-remote.test.mjs with a {alias:'forge', distinctMachine:false} entry and assert the reaper is built with finishRun and without `retired`. More generally, a review lens: every boolean guard on a constant roster needs a negative fixture.
5. `we:scripts/readiness/forge-slot-markers.mjs:387` — Add a case to we:forge-slot-markers.test.mjs ('keeps a marker while now precedes decommission') that sets clock to decommissionedAtMs - 1 and asserts the marker stays and telemetry calls stay at 0. More generally, a review lens: each `<`/`>=` comparison in a release predicate needs a fixture on each side.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7691@6cb7c4b1f159b4c7661537d040f3ef94e75fdf1d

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
