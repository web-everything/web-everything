---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/deploy.yml"]
dateOpened: "2026-12-19"
tags: []
---

# Prevention — Add a js-yaml structural test, e.g. in scripts/ci/__tests__, asserting that the deploy job's if:… (from web-everything/web-everything#7876 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/deploy.yml:97` — Add a js-yaml structural test, e.g. in scripts/ci/__tests__, asserting that the deploy job's `if:` gates workflow_dispatch to refs/heads/main and that `environment` equals production. Extend it to any workflow that holds deploy secrets.
2. `we:.github/workflows/deploy.yml:97` — Add `we:scripts/__tests__/deploy-security.test.mjs`. It should parse we:.github/workflows/deploy.yml and assert three things: `jobs.deploy.environment` is `production`; the dispatch clause of `jobs.deploy.if` is ANDed with `github.ref == 'refs/heads/main'`; and the same-repo push admission predicates are still present. Mutation-probe each assertion.
3. `we:.github/workflows/deploy.yml:55` — Add a read-only proof step, run with an admin token, that lists the repo-level and environment-level secret names. It fails if any production deploy secret name exists at repo or org scope, and records the evidence, as card #3810's Proof plan step 2 asks.
4. `we:.github/workflows/deploy.yml:42` — Add a deterministic environment-policy check and require each deployment guarantee to reference its named assertion.
5. `we:.github/workflows/deploy.yml:97` — Add a deterministic CI gate testing the dispatch predicate and auditing the production environment branch policy; require guarantee-to-test mappings with repository-qualified paths in review material.
6. `we:.github/workflows/deploy.yml:96` — Add a check:standards rule (or a Vitest file under scripts/ci/__tests__/) that parses we:.github/workflows/deploy.yml and asserts two things: the deploy job's `if:` only admits workflow_dispatch together with `github.ref == 'refs/heads/main'`, and `environment: production` is present. Also have the PR gate fail when a PR says it ran tests but changes no test file.
7. `we:.github/workflows/deploy.yml:42` — Add a check, scheduled or run inside the deploy job before any secret is used, that calls `gh api repos/{repo}/environments/production`. It should assert that deployment_branch_policy is set and only allows main, and that CLOUDFLARE_* are not repo-level secrets, failing closed otherwise.
8. `we:.github/workflows/deploy.yml:55` — Add a check:standards rule: when a workflow comment or `environment:` claims a secret is environment-scoped, grep every other .github/workflows/*.yml for `secrets.<NAME>` and fail if a job without that environment uses it. A lighter option is to split the header into deploy-only secrets (CLOUDFLARE_*) and shared secrets (FUI_READ_TOKEN, WE_APP_PRIVATE_KEY).

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7876@b7c0513d4d5901a99775adf2bf01d909969b60d0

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
