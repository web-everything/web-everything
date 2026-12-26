---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/heavy-admission.mjs", "we:scripts/lib/__tests__/trim-log.test.mjs", "we:scripts/readiness/remote-exec.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs", "we:scripts/readiness/__tests__/remote-exec.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a case with a name over 200 characters made only of short words, such as 'docs/' plus repeate… (from web-everything/web-everything#8097 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/heavy-admission.mjs:1021` — Add a case with a name over 200 characters made only of short words, such as 'docs/' plus repeated 'word-' pieces, expecting 'withheld'. For the class: a mutation gate on the redaction rule functions that requires each condition of keptName to redden a named test when removed.
2. `we:scripts/lib/__tests__/trim-log.test.mjs:145` — In the test, give the scratch folder the user's own group first (chownSync(root, process.getuid(), process.getgid())), or read the bit back in the hook and compare with that value. For the class: a macOS test run with TMPDIR in a folder of a foreign group, for tests that assert special permission bits.
3. `we:scripts/readiness/remote-exec.mjs:1499` — Add a deterministic child-process regression covering nonconfigurable constructor getters on rejected native promises, asserting normal process exit and exactly one warning record.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8097@de1c1b701c52273f08cdb79cda0c75d0d3760c9c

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
