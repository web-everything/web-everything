---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/alpha-handover.mjs", "we:scripts/alpha-handover.mjs", "we:.github/workflows/ci.yml", "we:scripts/lib/__tests__/alpha-handover.test.mjs", "we:scripts/__tests__/alpha-handover.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic failure-injection test that creates a partial extracted file before throwing and asse… (from plateauapp/plateau-app#391 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/alpha-handover.mjs:33` — Add a deterministic failure-injection test that creates a partial extracted file before throwing and asserts destination cleanup; extract into a temporary directory and publish it only after success.
2. `we:scripts/alpha-handover.mjs:19` — Add a spawned-command test with stand-in `gh` and `unzip` on PATH, as we:fui-snapshot.test.mjs does for the downloader, asserting a non-zero exit, a fixed sentence on non-JSON output, and the time limit. As a gate for the class: a check:standards rule that every scripts/*.mjs command run by a workflow is spawned by at least one test.
3. `we:.github/workflows/ci.yml:64` — In we:scripts/ci-secrets.test.mjs, assert that the first step of fui-source is this guard with its exact `if` and an `exit 1`, without continue-on-error, or compare the ordered step names of fui-source exactly, as we:alpha-workflows.test.mjs does for the alpha's deploy job.
4. `we:scripts/lib/alpha-handover.mjs:11` — Add a deterministic failure-injection test that writes partial output before throwing and asserts the documented cleanup behavior, or narrow the contract to the pre-extraction refusals actually guaranteed.
5. `we:scripts/lib/alpha-handover.mjs:32` — Add a deterministic extraction-failure test that writes a partial destination, throws from unzip, and asserts destination cleanup; either implement that cleanup or narrow the promised contract.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#391@00043414c119052597de8f442d6c586b29fb34da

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
