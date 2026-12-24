---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci-card-only.mjs", "we:scripts/ci/spec-tests.mjs", "we:scripts/__tests__/ci-card-only.test.mjs", "we:scripts/ci/__tests__/spec-tests.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a deterministic parameterized CLI test that fails only the strict raw-diff invocation and ass… (from web-everything/web-everything#7915 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci-card-only.mjs:183` — Add a deterministic parameterized CLI test that fails only the strict raw-diff invocation and asserts legacy light=true for cards/docs and light=false for spec changes, with no tier=spec output.
2. `we:scripts/ci/spec-tests.mjs:2` — In the wiring slice, add a workflow test beside we:scripts/ci/__tests__/ci-shard-steps.test.mjs. It should fail if any we:ci.yml step that calls we:scripts/ci/spec-tests.mjs can run on merge_group, or if --spec-tier is passed without `tier` being exported and read. A cheap addition is for we:scripts/ci/spec-tests.mjs to exit non-zero when GITHUB_EVENT_NAME is merge_group, with a named test.
3. `we:scripts/ci-card-only.mjs:169` — Add a CLI test in we:ci-card-only.test.mjs whose fixture produces a raw diff over 256 KB, and assert that stderr contains 'strict spec diff failed' (the maxBuffer path) rather than 'declined' (the parser path). Cover the timeout with a slow git stub on PATH.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7915@d646d7da01fe5915b7fd2fb8ed8f7797ff2f8f12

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
