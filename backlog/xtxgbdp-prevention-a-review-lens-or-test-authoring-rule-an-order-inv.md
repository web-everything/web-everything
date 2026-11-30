---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/approval-merge-gate.test.mjs", "we:scripts/lib/approval-merge-gate.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — A review lens or test-authoring rule: an order-invariance test must use at least two distinct inp… (from web-everything/web-everything#7684 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/approval-merge-gate.test.mjs:49` — A review lens or test-authoring rule: an order-invariance test must use at least two distinct inputs whose natural order is not already sorted, and a mutation probe must drop the sort and see a named test go red. Running mutations on new gate libraries in CI (for example with Stryker) would catch this whole class of vacuous test.
2. `we:scripts/lib/approval-merge-gate.mjs:45` — For each fail-closed guard in a gate library, add a fixture that only that guard rejects (here: non-canonical base64 that decodes to valid JSON, and invalid UTF-8 bytes inside valid JSON), and confirm each with a mutation probe.
3. `we:scripts/lib/__tests__/approval-merge-gate.test.mjs:1` — A deterministic check (a check:standards rule or a codex-build post-step) that reads the prep's 'Size: at most N changed lines' and compares it with `git diff --numstat origin/main...HEAD`.
4. `we:scripts/lib/approval-merge-gate.mjs:50` — Run mutation testing (e.g. a Stryker run limited to fail-closed security libs such as we:scripts/lib/approval-merge-gate.mjs) as a check that fails when a guard clause survives deletion.
5. `we:scripts/lib/approval-merge-gate.mjs:43` — Assert the specific `why` reason (e.g. 'unknown: invalid config base64') in fail-closed tests, not just the generic /^unknown: / match, and back that with the same mutation-testing check.
6. `we:scripts/lib/approval-merge-gate.mjs:49` — Add a PR-body lint that fails when a prep's Acceptance names required pasted outputs ('Paste ... in the PR body') and the PR body has no matching section.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7684@2587188d37d7a6f166685872dfb7a54e68a04dc2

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
