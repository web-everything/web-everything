---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:pnpm-workspace.yaml", "we:scripts/ci/setup-pnpm.mjs", "we:scripts/lib/review-escalation.mjs", "we:.github/workflows/ci-self.yml", "we:scripts/ci/__tests__/setup-pnpm.test.mjs", "we:scripts/lib/__tests__/review-escalation.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a deterministic installation-policy test suite using controlled registry fixtures and the pin… (from web-everything/web-everything#7950 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:pnpm-workspace.yaml:2` — Add a deterministic installation-policy test suite using controlled registry fixtures and the pinned pnpm executable; assert rejection for recent and undated releases, acceptance for an old release, and absence of an unapproved build-script sentinel alongside an approved control.
2. `we:scripts/ci/setup-pnpm.mjs:29` — Make the check an allowlist: refuse any devEngines key other than packageManager (and engines.runtime, if pnpm reads it), and add a 'devEngines.runtime' row to the existing refusal table in we:scripts/ci/__tests__/setup-pnpm.test.mjs.
3. `we:scripts/lib/review-escalation.mjs:267` — Finish backlog item 2935: add we:package-lock.json, we:npm-shrinkwrap.json and .npmrc to BLAST_RADIUS, or derive the list from the install inputs. Add them to the 'root pnpm files escalate' test, at least until npm is removed.
4. `we:.github/workflows/ci-self.yml:28` — Add a deterministic assertion in we:scripts/ci/__tests__/ci-self-workflow.test.mjs that the rehearsal runs on the intended Linux runner.
5. `we:scripts/ci/setup-pnpm.mjs:3` — Record every mocked fetch call and assert exactly one request in the named registry-error test in we:scripts/ci/__tests__/setup-pnpm.test.mjs.
6. `we:scripts/ci/__tests__/setup-pnpm.test.mjs:25` — Add deterministic install-policy integration tests using controlled registry metadata to the Linux rehearsal; this guard requires a future backlog item.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7950@e75d0eab4f7d6202fa517e14e36448e9678a163e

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
