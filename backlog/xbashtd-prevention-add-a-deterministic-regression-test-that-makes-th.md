---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci-card-only.mjs", "we:scripts/__tests__/ci-card-only.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic regression test that makes the second name-only diff fail after the first ret… (from web-everything/web-everything#8247 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci-card-only.mjs:304` — Add a deterministic regression test that makes the second name-only diff fail after the first returns cards, asserts light=false, and fails when the files reset is removed.
2. `we:scripts/ci-card-only.mjs:288` — Run the existing 'we:AGENTS.md rides along with new counts only' CLI test over both tiers (it.each with --spec-tier=1 and --standards-tier=1), so every tier that can answer light has a changed-prose case.
3. `we:scripts/ci-card-only.mjs:304` — Add a CLI test with a git wrapper on PATH that fails only the second --name-only diff of a merge_group run and expects light=false.
4. `we:scripts/ci-card-only.mjs` — Add a deterministic test that supplies a successful cards-only group diff followed by a failed last-entry diff and asserts `light=false`.
5. `we:scripts/ci-card-only.mjs` — Add the named failure-injection regression test to we:web-everything/web-everything/scripts/__tests__/ci-card-only.test.mjs and verify that removing the files reset makes it fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8247@1ba7f946267855a3e423a83f825637ddfbf8384b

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
