---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/ci-spec-light-tier.test.mjs", "we:scripts/ci-card-only.mjs", "we:.github/workflows/ci.yml", "we:scripts/__tests__/ci-card-only.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic raw-stdout protocol test table covering exact valid output, missing final new… (from web-everything/web-everything#8260 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/ci-spec-light-tier.test.mjs:112` — Add a deterministic raw-stdout protocol test table covering exact valid output, missing final newline, and extra final newlines, with assertions on the workflow output.
2. `we:scripts/ci-card-only.mjs:134` — Add a case to we:scripts/__tests__/ci-card-only.test.mjs: a merge group with a standards change, whose last entry changes we:docs/a.md, must answer light=false. As a durable gate, run a mutation check over the accept and refuse branches of we:scripts/ci-card-only.mjs that fails when a mutated branch reddens no test.
3. `we:.github/workflows/ci.yml:168` — Add a case to 'the answer of the deciding script' in we:scripts/ci/__tests__/ci-spec-light-tier.test.mjs: a node stub that prints light=true and exits 1 must give a failing step and write no light=true to the output file. A lint rule in check:standards could also refuse `; printf` after a command inside a captured `$(...)` in workflow run blocks.
4. `we:scripts/ci-card-only.mjs:134` — Add a named regression test with a net standards change and an ordinary documentation change in the last entry, asserting light=false; include it in the existing CI test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8260@10d09e2f88c25fcb19487a850fb92cc8a47d6bd4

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
