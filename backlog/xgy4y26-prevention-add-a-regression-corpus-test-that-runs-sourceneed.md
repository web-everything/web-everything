---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/needs-git-route.mjs", "we:scripts/readiness/forge-slot-markers.mjs", "we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/__tests__/needs-git-route.test.mjs", "we:scripts/readiness/__tests__/forge-slot-markers.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a regression corpus test that runs sourceNeedsGit over the repo's real test files and asserts… (from web-everything/web-everything#7691 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/needs-git-route.mjs:23` — Add a regression corpus test that runs sourceNeedsGit over the repo's real test files and asserts that no file mentioning git only in comments is flagged. Alternatively, keep the uncertain fallback in the requireProof path only and add a fixture `const r = /x/; // see \`git fetch\` via child_process` that asserts false.
2. `we:scripts/readiness/needs-git-route.mjs:155` — Add a tracked metric or test that runs selectionUnproven over a sample of real repo test files and asserts the proven fraction stays above a floor. A real lexer (for example acorn or es-module-lexer) would remove the slash ambiguity.
3. `we:scripts/readiness/forge-slot-markers.mjs:405` — In a retired reaper, filter `held` to `marker.host === host` (and to unreadable markers if desired). Add a test that a live mesa-01 marker raises no stuck event from the forge-retired reaper.
4. `we:scripts/readiness/heavy-admission.mjs:1444` — Add two negative tests. In heavy-admission-remote, stub RETIRED_REMOTE_HOSTS with an entry lacking distinctMachine and assert createMarkerReaper gets no `retired` option. In forge-slot-markers, set the clock before decommissionedAtMs and assert the marker is held. A cheap durable guard is a check:standards rule requiring every predicate in a release or authorization condition to have a mutation-tested negative case (lane-level mutation check on guard files).

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7691@2f6e2e6ec0dff378cc3856f5f8300e425e5caa9e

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
