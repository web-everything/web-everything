---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/alpha-handover.mjs", "we:scripts/lib/fui-snapshot.test.mjs", "we:.github/workflows/deploy-alpha.yml", "we:scripts/__tests__/alpha-handover.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a SIGINT/SIGTERM/SIGHUP case to 'the alpha-handover command' tests: start with FIXTURE_HANG, send the… (from plateauapp/plateau-app#394 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/alpha-handover.mjs:10` — Add a SIGINT/SIGTERM/SIGHUP case to 'the alpha-handover command' tests: start with FIXTURE_HANG, send the signal, and assert that the tool's pid is gone. Alternatively, have runTool register the handlers itself, so that no caller can forget them.
2. `we:scripts/lib/fui-snapshot.test.mjs:701` — Make the follower strict: collect imports with a real parser or a bundler's metafile, or have the test fail on any `import` or `export … from` in a listed file that the pattern did not consume, including `import(`. Add a fixture with a multi-line and a dynamic import.
3. `we:.github/workflows/deploy-alpha.yml:225` — Run the record step whenever the deploy step was started (outcome is not 'skipped'), or note an intended owner before publishing. Pin that `if:` in we:scripts/alpha-workflows.test.mjs.
4. `we:.github/workflows/deploy-alpha.yml:235` — Give the secrets upload and the two verify steps `if: always() && steps.deploy.outcome == 'success'`, and assert in we:scripts/alpha-workflows.test.mjs that every verify step after the deploy depends on the deploy's outcome alone.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#394@35982a41a1c6fbca39b6199456deb2a295055458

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
