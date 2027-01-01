---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/pnpm-workflows.test.mjs", "we:.github/workflows/publish-contracts.yml"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Make the deterministic guard distinguish package-manager subcommands and add parameterized regres… (from web-everything/web-everything#8288 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/pnpm-workflows.test.mjs:109` — Make the deterministic guard distinguish package-manager subcommands and add parameterized regression tests rejecting package-script invocations named pack and publish.
2. `we:scripts/ci/__tests__/pnpm-workflows.test.mjs:100` — Turn the guard into an allow-list: in these jobs every `run` command, `uses`, `shell` and `env` key must equal a listed entry, and anything else is a fault. Add negative cases for `--ignore-scripts=false`, `node_modules/.bin/*`, GITHUB_ENV/GITHUB_PATH writes, `shell:` and BASH_ENV.
3. `we:.github/workflows/publish-contracts.yml:379` — Store NPM_TOKEN only as a secret of the environment npm-publish, or use trusted publishing and delete the token. Add a scheduled admin-side check that no publishing secret exists at repository level.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8288@375243ac6e03605ba0dcdcb725495aa8f19205f3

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
