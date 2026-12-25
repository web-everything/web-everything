---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/ci.yml"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a deterministic workflow configuration gate with named cases such as ci_runner_defaults and ci_runner… (from frontier-ui/frontierui#194 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/ci.yml:55` — Add a deterministic workflow configuration gate with named cases such as ci_runner_defaults and ci_runner_override: assert the exact unit/layout runner selections with CI_RUNS_ON unset and configured, and assert that PHP setup runs only in the unset case.
2. `we:.github/workflows/ci.yml:153` — Add a `check:standards` rule that parses we:.github/workflows/ci.yml and asserts that only `unit` and `layout` reference `vars.CI_RUNS_ON`, that each has its GitHub-hosted fallback, and that `ssr`, `already-tested` and `test` have a literal GitHub-hosted `runs-on`.
3. `we:.github/workflows/ci.yml:55` — Before setting the variable, register the runners as ephemeral (`config.sh --ephemeral`, or a container or VM per job). Add a `check:standards` rule that any job able to run on a self-hosted label must carry a marker label such as `ephemeral`, and that no such workflow is used while the repo is public.
4. `we:.github/workflows/ci.yml:55` — Add a deterministic workflow contract test covering both unset and configured CI_RUNS_ON values, with assertions on runner selection and PHP setup execution.
5. `we:.github/workflows/ci.yml:55` — Add a deterministic workflow-contract gate, for example we:frontier-ui/frontierui/tests/ci-workflow.test.mjs, with proposed cases unset_variable_preserves_default_runners, configured_variable_routes_unit_and_layout, php_setup_runs_only_without_override, fixed_jobs_remain_github_hosted, and movable_jobs_use_no_secrets. Assert exact runner values and PHP-step eligibility for both absent and configured variables, plus fixed-job routing and secret-reference constraints. These names are proposed, not observed tests; no mutation result is claimed.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#194@9a6bc05637b1913cab4e00a226cde2cac1c909ad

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
