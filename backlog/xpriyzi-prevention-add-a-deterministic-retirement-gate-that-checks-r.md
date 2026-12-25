---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/1245-reference-runtime-blocks-router-navigation-are-duplicated-an.md", "we:backlog/3523-coverage-deleted-by-the-we-is-contract-only-migration-was-ne.md", "we:backlog/171-loader-determinate-progress-forwarding.md"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic retirement gate that checks remaining import resolution and verifies the cano… (from web-everything/web-everything#8041 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/1245-reference-runtime-blocks-router-navigation-are-duplicated-an.md:161` — Add a deterministic retirement gate that checks remaining import resolution and verifies the canonical repository's named replacement suites are collected by required CI; reference those checks alongside retirement claims.
2. `we:backlog/3523-coverage-deleted-by-the-we-is-contract-only-migration-was-ne.md:50` — Extend gate 5c (findDanglingGraduatedTargets) to treat a bare repository path in graduatedTo as we:, with a named case in we:citation-check.test.mjs. Also have check:standards refuse a newly resolved card whose Done when still says "Executable — TODO". Open card #3502 covers only repository-qualified paths, so the bare-path case needs filing.
3. `we:backlog/171-loader-determinate-progress-forwarding.md:10` — The same gate 5c extension: resolve bare graduatedTo paths as we:, so a pull request that deletes a file named by a resolved card is told about it. Not covered by #3502 as written.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8041@af94332829470ddea222bdedd0c90ea8dfa9b1c0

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
