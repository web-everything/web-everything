---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/codex-direct-task.mjs", "we:scripts/__tests__/codex-direct-task.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a harness case in we:heavy-admission-sandbox-preflight.test.mjs, e.g. 'enforce repair preflig… (from web-everything/web-everything#7646 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/codex-direct-task.mjs:1465` — Add a harness case in we:heavy-admission-sandbox-preflight.test.mjs, e.g. 'enforce repair preflight failure stops the repair builder and second gate': repair: true, with `change` failing only when probes === 2. Assert a rejection with heavy-queue-sandbox-unwritable, builders === 1 and gateExecFn called once. More broadly, add a review-lens rule: every 'before every X' guarantee needs one refusal test per call site.
2. `we:scripts/codex-direct-task.mjs:1183` — Add a review lens or lint rule saying that fail() messages in sandbox/evidence validators may name the check that failed but must not interpolate raw run.stdout or run.stderr. The detail should go only to the probe's own log file, which the error already points to. Add a test asserting that a secret-looking stdout token is absent from both the thrown message and sandboxPreflights[].message.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7646@94f8308261f956ddf61919bbdfd4b3d9468fab3b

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
