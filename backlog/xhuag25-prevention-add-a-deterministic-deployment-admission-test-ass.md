---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/ci.yml", "we:scripts/ci-runners.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic deployment-admission test asserting refusal when the required main CI run is queued o… (from plateauapp/plateau-app#440 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/ci.yml:27` — Add a deterministic deployment-admission test asserting refusal when the required main CI run is queued or cancelled, and require it in CI.
2. `we:.github/workflows/ci.yml:137` — Add a first step to test-part and e2e, for our own machine only, that fails if a marker from an earlier job is present in the home or work folder. Pin it with a named test in we:scripts/ci-runners.test.mjs, and state the one-clean-environment-per-job rule in the head of we:.github/workflows/ci.yml.
3. `we:.github/workflows/ci.yml:224` — Add a job in we:.github/workflows/ci.yml that runs only on `schedule` when a part failed and reports it where the operator looks, with a named test in we:scripts/ci-runners.test.mjs that pins its condition.
4. `we:scripts/ci-runners.test.mjs:60` — In we:scripts/ci-runners.test.mjs, allow only a fixed list of reviewed actions at their reviewed commits across all workflows, compared without regard to letter case, and add a differently spelled cache step to the examples.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#440@e3988b1284d195b95f46b25f4d3e536f25b471c2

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
