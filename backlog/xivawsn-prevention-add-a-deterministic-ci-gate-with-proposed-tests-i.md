---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/run-tests.mjs", "we:scripts/__tests__/run-tests.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a deterministic CI gate with proposed tests in we:plateauapp/plateau-app/scripts/run-tests.test.mjs n… (from plateauapp/plateau-app#325 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/run-tests.mjs:12` — Add a deterministic CI gate with proposed tests in we:plateauapp/plateau-app/scripts/run-tests.test.mjs named routes_when_configured, runs_locally_without_router, runs_locally_in_ci, runs_locally_with_override, and preserves_arguments, asserting the selected executable and exact arguments. Add ignores_linked_node_modules asserting Git ignores the symlink, and a router integration test routes_only_git_known_files asserting staged new files reach the destination while untracked files do not. These are proposed tests, not verified existing coverage.
2. `we:scripts/run-tests.mjs:12` — Add we:scripts/run-tests.test.mjs, which the existing scripts/**/*.test.mjs include already picks up. Use a temporary HOME with a stub route and a stub npx to assert the program chosen, the exact arguments and the exit code for each case. For the whole class, add a check:standards rule that a new scripts/*.mjs started from we:package.json needs a sibling test file.
3. `we:scripts/run-tests.mjs:13` — Have the routing recipe also send the Standards lint tool and drop the hermetic setting, or have the runner print the skipped flow-lint tests as NOT RUN HERE. A deterministic check could compare the skipped count of a routed run with a local one and fail when it grows.
4. `we:scripts/run-tests.mjs:12` — Add a deterministic launcher test gate with named cases routes_by_default_when_configured, runs_locally_without_router, runs_locally_in_ci, explicit_override_runs_locally, and forwards_arguments_unchanged, asserting the executable and argument vector with environment defaults controlled. Separately defend the transfer claim with transfers_only_git_known_files, asserting staged-file inclusion and untracked-file exclusion. These are suggested test names, not tests shown in the material.
5. `we:scripts/run-tests.mjs:12` — Add a deterministic launcher test gate, with proposed cases in we:plateauapp/plateau-app/scripts/run-tests.test.mjs named routesByDefaultWithRouter, runsLocallyWithoutRouter, runsLocallyInCI, honorsRunTestsHere, and forwardsArgumentsUnchanged. Assert the spawned executable and exact arguments; explicitly leave CI and RUN_TESTS_HERE unset in the default-routing case. Separately name an integration test asserting that tracked and staged files transfer while untracked files do not, to defend the stated transfer guarantee.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#325@30217ea96a0f3bf82e337345285d1fd914ca63aa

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
