---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/launcher-lane-first-call.test.mjs", "we:scripts/pr-land.mjs", "we:scripts/__tests__/pr-land.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic parameterized regression test that reaches renumbering, independently fails i… (from web-everything/web-everything#8314 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/launcher-lane-first-call.test.mjs` — Add a deterministic parameterized regression test that reaches renumbering, independently fails identity and locus validation, and asserts no renumbering commit or subsequent push.
2. `we:scripts/__tests__/launcher-lane-first-call.test.mjs:388` — Use `import { execFileSync } from "node:child_process"` in the stub source, or pass the function through globalThis. As a class guard: pin an exact minimum Node in .nvmrc and we:package.json engines, and add a check:standards rule that refuses built-ins newer than that minimum.
3. `we:scripts/pr-land.mjs:1939` — Accept the primary's path only when it equals the known primary checkout for that repository, and run the pull under the checked settings, or skip the sync from a lane. Add a launcher test with a foreign alternates file that expects the marker program not to run. As a class guard: a lint that refuses a git call in we:scripts/pr-land.mjs that does not take its env from pushEnv.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8314@46b2509f874e23c40f7a5011e428f82c7e8610b0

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
