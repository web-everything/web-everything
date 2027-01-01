---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/launcher-lane-first-call.test.mjs", "we:scripts/lib/pr-size-admission.mjs", "we:scripts/pr-land.mjs", "we:scripts/operations/probation-heal-run.mjs", "we:scripts/lib/__tests__/pr-size-admission.test.mjs", "we:scripts/__tests__/pr-land.test.mjs", "we:scripts/operations/__tests__/probation-heal-run.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add the proposed tests using an ordered operation log, assert that refusal is terminal, and requi… (from web-everything/web-everything#8295 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/launcher-lane-first-call.test.mjs:257` — Add the proposed tests using an ordered operation log, assert that refusal is terminal, and require the suite in the launcher validation gate.
2. `we:scripts/__tests__/launcher-lane-first-call.test.mjs:77` — Let the stand-in ask the real git for the effective `core.sshCommand` and `core.hooksPath`, or count only entries below GIT_CONFIG_COUNT, and scrub GIT_CONFIG_* from the env that `land` passes on. A check:standards rule can flag test helpers that scan GIT_CONFIG_KEY_ without GIT_CONFIG_COUNT.
3. `we:scripts/lib/pr-size-admission.mjs:408` — Make the mock a spy and assert that it gets the checked env. The broader guard is a check:standards rule that flags a helper called with the lane folder and no checked env or exec.
4. `we:scripts/pr-land.mjs:977` — A check:standards rule that requires an explicit checked env on every execFileSync in we:scripts/pr-land.mjs with `cwd: REPO`, plus one card for a table test per stated guarantee.
5. `we:scripts/pr-land.mjs:1986` — Pass an exec with the checked environment from pr-land. A check:standards rule for helpers called with a lane folder and no checked env or exec would catch the class.
6. `we:scripts/operations/probation-heal-run.mjs:518` — Call `launcherLaneRefusal` right after each runner acquires its lane, and add a source scan that requires a lane check ahead of any git fetch in a launcher.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8295@0eb1fa70ea1a825b3ea247d3a952df3802471a1b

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
