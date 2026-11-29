---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/__tests__/heavy-admission-sandbox-preflight.test.mjs", "we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Review lens or test-plan template: every site that refuses in enforce mode (here the initial buil… (from web-everything/web-everything#7646 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/__tests__/heavy-admission-sandbox-preflight.test.mjs:131` — Review lens or test-plan template: every site that refuses in enforce mode (here the initial builder and each resumed repair) needs its own failure-injection test asserting that nothing downstream starts. Concretely, add a harness option such as `failProbe: n` and a per-site table test.
2. `we:scripts/readiness/heavy-admission.mjs:3333` — Add a deterministic CLI integration test to the existing test gate, asserting the resolved root, single protocol JSON output, and success/failure exit status.
3. `we:scripts/readiness/heavy-admission.mjs:3333` — Add a deterministic CLI integration test covering successful and failed probes, including exact JSON output and exit status.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7646@c729c9a349228cf814b1f0e85d4e572bf5f5cf7b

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
