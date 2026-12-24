---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/test-parts.test.mjs", "we:.github/workflows/ci.yml", "we:scripts/ci-secrets.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a deterministic test using the discovered suite, committed timing table, and CI matrix count that bou… (from plateauapp/plateau-app#321 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/test-parts.test.mjs:45` — Add a deterministic test using the discovered suite, committed timing table, and CI matrix count that bounds the spread of estimated part durations against an explicit balance budget.
2. `we:.github/workflows/ci.yml:53` — In we:scripts/ci-secrets.test.mjs, pin the exact ordered list of `fui-source` steps (their `uses` and `run` values), so any added step reddens a named test.
3. `we:.github/workflows/ci.yml:106` — Add a test that runs the pack script from we:.github/workflows/ci.yml in a temporary folder with a planted .netrc, a planted .npmrc holding _authToken, and a wrong PIN, and expects a non-zero exit each time. Also assert that the upload path equals `fui-artifact/`.
4. `we:scripts/ci-secrets.test.mjs:319` — In we:scripts/ci-secrets.test.mjs, require a 40-character commit on every `uses` in we:.github/workflows/ci.yml, and refuse `github.token` and `toJSON(github)` in the heavy jobs. In we:ci-runners.test.mjs, assert that the clear step comes before the download and that the port check comes before the preview start.
5. `we:scripts/test-parts.test.mjs:45` — Add a deterministic test using the discovered suite and committed timings that asserts an explicit acceptable spread between the four estimated partition durations.
6. `we:scripts/ci-secrets.test.mjs` — Add a deterministic fixture test that runs the packing script against clean and credential-bearing directories and inspects the resulting archive.
7. `we:scripts/test-parts.test.mjs:45` — Gate the four-part allocation with an explicit maximum estimated-load spread using discovered files and the committed timings; validate actual wall-clock claims separately with CI measurements.
8. `we:.github/workflows/ci.yml` — Add a deterministic stale-directory fixture test for artifact replacement and assert both heavy jobs invoke cleanup before unpacking.
9. `we:.github/workflows/ci.yml:120` — Add a review-lens or check:standards rule: when a job `needs:` an artifact-producing job, the producer's retention-days must cover the expected re-run window. Alternatively, make the consuming jobs fall back to a clear annotation telling the user to re-run all jobs.
10. `we:scripts/ci-secrets.test.mjs:334` — Add a check:standards or vitest rule that iterates every job and step in every workflow under .github/workflows and requires `uses:` to match `@[0-9a-f]{40}`.
11. `we:scripts/ci-secrets.test.mjs:326` — Reuse the GOLDEN_STEPS allowlist pattern from we:scripts/ci-secrets.test.mjs for we:.github/workflows/ci.yml's fui-source job, so any added or removed step or command is a deviation.
12. `we:.github/workflows/ci.yml:150` — Extend we:ci-runners.test.mjs: in test-part and e2e, assert the cleanup step comes before the download step, and run the Serve and Wait scripts under bash against a stub port, in the same style as the existing install-retry test.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#321@489674d190308629e705c3ccb650f9574035f046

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
