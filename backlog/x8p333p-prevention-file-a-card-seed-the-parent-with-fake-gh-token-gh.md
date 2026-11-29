---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/soak/__tests__/break-child-hermetic.test.mjs", "we:scripts/conveyor/soak/red-green.mjs", "we:scripts/conveyor/soak/run.mjs", "we:scripts/conveyor/soak/inert-docs.json", "we:docs/agent/testing/daemon-soak-io-defaults.md", "we:scripts/operations/review-job.mjs", "we:.github/workflows/ci.yml", "we:scripts/conveyor/soak/__tests__/red-green.test.mjs", "we:scripts/conveyor/soak/__tests__/run.test.mjs", "we:scripts/operations/__tests__/review-job.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — File a card. Seed the parent with fake GH_TOKEN, GH_HOST and GIT_CONFIG_COUNT values; assert the… (from web-everything/web-everything#7643 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/soak/__tests__/break-child-hermetic.test.mjs:154` — File a card. Seed the parent with fake GH_TOKEN, GH_HOST and GIT_CONFIG_COUNT values; assert the child's HOME and config paths are inside soak-break-state-* and differ from the parent's; assert the temp root is gone and the env is restored. Add a review-lens rule that an isolation assertion must fail when the isolation is removed.
2. `we:scripts/conveyor/soak/red-green.mjs:106` — File a card: extract runBreak with an injectable spawn and add one named test each for error, signal and null status.
3. `we:scripts/conveyor/soak/__tests__/break-child-hermetic.test.mjs:75` — File a card: raise the fixture git timeout to 60s or copy a smaller tree. A check:standards rule could flag short subprocess timeouts on whole-tree git operations in tests.
4. `we:scripts/conveyor/soak/run.mjs:64` — File a card: have we:scripts/conveyor/soak/run.mjs set up the clean env and then load the break modules with dynamic import (or re-spawn itself with that env), with a test asserting no import-time default resolves outside the private root.
5. `we:scripts/conveyor/soak/inert-docs.json:2` — File a card for the audited inert-prefix admission, covering whether backlog/ should be admissible, and track merge-queue soak runner minutes until then.
6. `we:scripts/conveyor/soak/__tests__/break-child-hermetic.test.mjs:87` — Add a pure unit test of breakChildEnv that seeds every stripped key with a fake value and asserts it is absent. In the child test, point the parent HOME and GH_CONFIG_DIR outside the asserted state root, and assert the env is restored and the root removed. As a review-lens rule, every isolation assertion needs a seeded hostile value that would break it.
7. `we:scripts/conveyor/soak/run.mjs:26` — Either narrow the comment to GitHub credentials, or build the child env from an allowlist (or a shared credential-key list) with a unit test that seeds SSH, askpass and provider keys and asserts they are absent.
8. `we:scripts/conveyor/soak/__tests__/break-child-hermetic.test.mjs:54` — Add a deterministic parameterized test that supplies fake values for every credential key and asserts their removal from breakChildEnv's result.
9. `we:docs/agent/testing/daemon-soak-io-defaults.md:45` — Add deterministic success-and-error tests asserting the original environment is restored and the captured temporary root no longer exists before fixture teardown.
10. `we:scripts/conveyor/soak/run.mjs:97` — Add a deterministic boundary test covering successful and throwing scenarios, with assertions before fixture teardown; require deletion of either cleanup operation to make that named test fail.
11. `we:scripts/conveyor/soak/__tests__/break-child-hermetic.test.mjs:134` — Assert that the child's home/config differ from the parent's (e.g. `call.home !== env.HOME` and `call.home` contains 'soak-break-state-'). A review lens that asks, for every 'isolated'/'overridden' assertion, whether the un-overridden default would also satisfy it would catch this class.
12. `we:scripts/conveyor/soak/run.mjs:28` — Have the sentinel gh (or the instrumented CHILD_ENV line) report the presence of every key breakChildEnv promises to remove, then assert they are all absent. A unit test on breakChildEnv itself could cover every listed key.
13. `we:scripts/conveyor/soak/run.mjs:98` — In the direct-CLI test, after the child exits, assert that no 'soak-break-state-*' entry remains under the fixture TMPDIR.
14. `we:scripts/operations/review-job.mjs:453` — A check:standards rule or lint that flags `isUnderTest(process.env)` next to an explicit env parameter. Alternatively, a test that lists every createReviewJobIo caller that uses the default visibility reader under Vitest.
15. `we:docs/agent/testing/daemon-soak-io-defaults.md:24` — A doc-vs-workflow assertion in we:daemon-io-default-scope.test.mjs (it already asserts doc sentences) that checks any step the doc names actually exists in the job.
16. `we:.github/workflows/ci.yml:663` — File the follow-up card to audit and admit a docs prefix; until then, update the we:.github/workflows/ci.yml header comment so it no longer promises the cheap skip.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7643@313015f7b2f406a27a3aaf8122ced4a4428cd642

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
