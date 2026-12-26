---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/check-packed-package.mjs", "we:.github/workflows/publish-contracts.yml", "we:scripts/ci/__tests__/check-packed-package.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic regression test for self-imported types with a runtime export but no declarat… (from web-everything/web-everything#8077 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/check-packed-package.mjs:152` — Add a deterministic regression test for self-imported types with a runtime export but no declaration, and apply the appropriate type-resolution check to the export target.
2. `we:scripts/ci/check-packed-package.mjs:84` — Add a deterministic invalid-condition-key test matrix and reject numeric condition keys at every conditional-map level.
3. `we:scripts/ci/check-packed-package.mjs:25` — Extend we:scripts/__tests__/deploy-security.test.mjs with named cases for each listed constraint, asserting checker exit status: 'refuses wildcard exports', 'refuses an existing extensionless main', 'refuses inline type imports with declarations only', 'refuses query and encoded paths', 'refuses extensionless JSON requires', 'refuses directory-main resolution', 'refuses source filenames backed only by declarations', and 'refuses deeply bracketed expressions'; first reconcile any refusal that is not actually intended.
4. `we:.github/workflows/publish-contracts.yml:107` — File a card to create `npm-publish` with a deployment branch policy of `main` before NPM_TRUSTED_PUBLISHING is set. Add a scheduled or check:standards probe that reads the environments API and fails when an environment named in a workflow is missing or has no branch policy.
5. `we:scripts/ci/check-packed-package.mjs:244` — Add a case to the 'does not print what a file holds' tests with a source file whose name holds a line break and `::warning::`, and assert that no output line starts with `::warning::`.
6. `we:scripts/ci/check-packed-package.mjs:24` — Add a deterministic, table-driven test covering each documented refusal, using existing target files where appropriate so missing-file defaults cannot satisfy the rejection assertion accidentally.
7. `we:scripts/ci/check-packed-package.mjs` — Add deterministic cases named 'refuses integer export condition keys' and 'refuses imports keys beginning #/' to we:web-everything/web-everything/scripts/__tests__/deploy-security.test.mjs, asserting checker exit status 1.
8. `we:scripts/ci/check-packed-package.mjs:24` — Extend the parameterized rejection matrix in we:web-everything/web-everything/scripts/__tests__/deploy-security.test.mjs with one named case for each listed guarantee, asserting exit status 1; maintain an explicit guarantee-to-case mapping.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8077@9539a8339a2eb7fbdcce70792e7e066eca99011a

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
