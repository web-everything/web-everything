---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/merge-owner-check.test.mjs", "we:scripts/lib/merge-owner-check.mjs", "we:scripts/merge-ai-prs.mjs", "we:scripts/lib/run-in-group.mjs", "we:scripts/__tests__/merge-ai-prs.test.mjs", "we:scripts/lib/__tests__/run-in-group.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Preserve the isolation preload in these subprocess environments and add a deterministic regressio… (from web-everything/web-everything#8241 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/merge-owner-check.test.mjs` — Preserve the isolation preload in these subprocess environments and add a deterministic regression asserting the isolated os.userInfo().homedir inside a child launched with a replacement environment.
2. `we:scripts/lib/merge-owner-check.mjs:227` — Add a deterministic transport-options test with an allowing owner command and no callLimitMs override, asserting exactly 60000 milliseconds for enqueue and 30000 for direct merge.
3. `we:scripts/merge-ai-prs.mjs:8051` — In the prestage case 'another name leaves the request untouched', assert that the held run's gh calls contain no `pr comment` and no `pr edit --base`, using a fixture that has a stacked PR and a coverage gap.
4. `we:scripts/lib/run-in-group.mjs:17` — Add a test that starts we:scripts/lib/run-in-group.mjs directly with a caller pid that is not its parent, and asserts exit 1 and that the command never ran.
5. `we:scripts/lib/merge-owner-check.mjs:72` — On ENOENT at the fixed path, call lstat: if an entry exists, treat the setting as broken and hold. Add a dangling-link row to the 'file at the fixed place' tests.
6. `we:scripts/merge-ai-prs.mjs:8364` — Extend the source scan in we:scripts/lib/__tests__/merge-owner-check.test.mjs to list every push to main (MAIN_PUSH_OK or refs/heads/main), each either asking first or on a named exemption list, and state the exemption in the doc.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8241@98584049f792235ef3c18668fc956973e2e67fd3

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
