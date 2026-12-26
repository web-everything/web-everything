---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/check-packed-package.mjs", "we:.github/workflows/publish-contracts.yml", "we:backlog/8772-the-check-of-a-packed-package-refuses-odd-entry-maps-and-typ.md", "we:scripts/ci/__tests__/check-packed-package.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic regression test asserting that an ordinary object's require('./field') call p… (from web-everything/web-everything#8077 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/check-packed-package.mjs:237` — Add a deterministic regression test asserting that an ordinary object's require('./field') call passes without a field file, while module.require('./field') remains rejected.
2. `we:.github/workflows/publish-contracts.yml:19` — Add a scripted check that reads the environment's deployment branch policy through the GitHub API and fails unless `npm-publish` allows only main. Run it before NPM_TRUSTED_PUBLISHING is turned on, and move NPM_TOKEN from a repository secret to a secret of that environment.
3. `we:backlog/8772-the-check-of-a-packed-package-refuses-odd-entry-maps-and-typ.md:22` — Implement the two planned table-driven tests, with a pass/refuse assertion for every documented exception and a missing-file assertion for wildcard targets; keep the exception inventory and test table linked by a deterministic completeness check.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8077@791de4fa1060f54b37b7bacfc381c2e0d0b7a86c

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
