---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/ci-timings-refresh.yml", "we:scripts/ci/__tests__/ci-timings-refresh-workflow.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Add cases to the existing actual-shell probes: a changed integration entry, an oversized artifact… (from web-everything/web-everything#7927 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/ci-timings-refresh.yml:195` — Add cases to the existing actual-shell probes: a changed integration entry, an oversized artifact, a failed measure job and an ambiguous ref. A review lens should say that a hash or snapshot pin does not count as the named test for a behavioural guarantee.
2. `we:.github/workflows/ci-timings-refresh.yml:169` — Check out `ref: ${{ github.sha }}`, or say 'dispatch a new run' in the refusal. A check:standards rule could flag a workflow that checks out a branch name and then asserts HEAD equals GITHUB_SHA.
3. `we:.github/workflows/ci-timings-refresh.yml:195` — Add refusal cases to the existing it.each tables: changed integration value, oversized artifact listing entry, total_count mismatch, measure conclusion not success, symlinked artifact directory. Back them with a mutation check that drops each jq/select clause with the hash re-pinned and requires a named behavioural test to redden.
4. `we:scripts/ci/__tests__/ci-timings-refresh-workflow.test.mjs:168` — In fleetKeyViolations, flag any `${{ }}` expression that uses the secrets context without a static name (toJSON(secrets), secrets[...]) as well as `secrets: inherit`, in every scanned job, and add a negative fixture for each form.
5. `we:.github/workflows/ci-timings-refresh.yml:197` — Write the target from jq's validated output instead of `cp`, matching the formatting we:refresh-timings.mjs produces, and add a 'duplicate key' case to the artifact refusal table.
6. `we:.github/workflows/ci-timings-refresh.yml` — Add a deterministic workflow-shell test that supplies a successful measure job from an earlier attempt and only publish in the current attempt, then asserts that publication recovery succeeds using the appropriate measurement evidence.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7927@67f09837dae83f40eb1ea715487bba2217bb8843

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
