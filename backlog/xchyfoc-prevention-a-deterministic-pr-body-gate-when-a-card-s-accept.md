---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/secret-scrub.test.mjs", "we:scripts/__tests__/rust-scan-secret-scrub-parity.test.mjs", "we:scripts/lib/secret-scrub.mjs", "we:scripts/lib/__tests__/secret-scrub.test.mjs"]
dateOpened: "2026-12-21"
tags: []
---

# Prevention — A deterministic PR-body gate: when a card's Acceptance requires output or evidence in the PR body… (from web-everything/web-everything#7900 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/secret-scrub.test.mjs` — A deterministic PR-body gate: when a card's Acceptance requires output or evidence in the PR body, fail if the body has no matching fenced output or evidence link.
2. `we:scripts/__tests__/rust-scan-secret-scrub-parity.test.mjs:61` — In the CI integration job, fail if any rust-scan-*-parity test is pending: either check the vitest JSON report for numPendingTests==0 on those files, or make hasCargo throw instead of skip when CI is set.
3. `we:scripts/lib/secret-scrub.mjs:305` — Add a PR gate that, when the prep's Acceptance lists evidence outputs, requires the PR body or an attached artifact to include the pinned base and head shas and the scanned, flagged and mismatch counts.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7900@7c85b71bb50ea9dac59d602fd050864c0e77fc7d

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
