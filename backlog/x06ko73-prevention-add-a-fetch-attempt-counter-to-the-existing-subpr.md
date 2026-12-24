---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/setup-pnpm.mjs", "we:scripts/lib/review-escalation.mjs", "we:scripts/lib/lane-deps-installer.mjs", "we:scripts/ci/__tests__/setup-pnpm.test.mjs", "we:scripts/lib/__tests__/review-escalation.test.mjs", "we:scripts/lib/__tests__/lane-deps-installer.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a fetch-attempt counter to the existing subprocess fixture and assert exactly one attempt for… (from web-everything/web-everything#7950 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/setup-pnpm.mjs:3` — Add a fetch-attempt counter to the existing subprocess fixture and assert exactly one attempt for a registry error.
2. `we:scripts/lib/review-escalation.mjs:267` — A deterministic test in we:review-escalation.test.mjs that every root install input (all lock files in EXTRA_DENY, plus .npmrc) makes scoreEscalation escalate, with those names added to BLAST_RADIUS.
3. `we:scripts/lib/lane-deps-installer.mjs:175` — In runDepsInstaller, do not fall back when pnpm reports a policy refusal (release age or missing time), with a named test in we:lane-deps-installer.test.mjs that feeds such an error and expects a throw and no npm call.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7950@04be43e56f5adb54c1959ba0d23399e3b4295ece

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
