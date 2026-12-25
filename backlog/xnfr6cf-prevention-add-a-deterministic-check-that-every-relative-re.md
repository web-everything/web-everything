---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:blocks/stepper/contract.ts", "we:backlog/3523-coverage-deleted-by-the-we-is-contract-only-migration-was-ne.md", "we:scripts/ci/removed-tests.json", "we:blocks/stepper/__tests__/contract.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic check that every relative re-export in contracts/*.ts resolves to an existing… (from web-everything/web-everything#8041 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:blocks/stepper/contract.ts:7` — Add a deterministic check that every relative re-export in contracts/*.ts resolves to an existing file, or type-check contracts/ in the standards job.
2. `we:backlog/3523-coverage-deleted-by-the-we-is-contract-only-migration-was-ne.md:5` — Make findDanglingGraduatedTargets treat an unprefixed value that looks like a path as a we: path and report it when missing, with a named case in we:scripts/__tests__/citation-check.test.mjs. Also refuse to resolve a card whose 'Executable' line is still TODO.
3. `we:scripts/ci/removed-tests.json:2` — Add a deterministic migration gate that checks repository-qualified destination suites, preserved test cases and assertions, and inclusion in the required CI job against a pinned destination revision.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8041@e3140becbf0b30d985341e8e066cc478579e7aed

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
