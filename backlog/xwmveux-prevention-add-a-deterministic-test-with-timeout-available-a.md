---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/fetch-main-history.test.mjs", "we:scripts/ci/fetch-main-history.sh"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic test with timeout available and MAIN_FETCH_TIMEOUT_SECONDS unset that records… (from web-everything/web-everything#8011 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/fetch-main-history.test.mjs` — Add a deterministic test with timeout available and MAIN_FETCH_TIMEOUT_SECONDS unset that records and asserts the default 120-second argument and delegated Git command.
2. `we:scripts/ci/fetch-main-history.sh:115` — Add a test with a stub `timeout` on PATH that records its arguments, and assert `-k 10 120 git ...` when MAIN_FETCH_TIMEOUT_SECONDS is unset. For the class: a check:standards rule that every `${VAR:-default}` in scripts/ci/*.sh whose variable a test overrides also has a test with it unset.
3. `we:scripts/ci/fetch-main-history.sh:115` — Add a test that starts the script detached with a hanging stub git, kills the group and asserts no descendant survives. `timeout --foreground` keeps the group but then signals only git itself, so its helper processes need checking. For the class: a check:standards rule that flags `timeout` without `--foreground` in scripts that urgent-verify's gates run.
4. `we:scripts/ci/fetch-main-history.sh:116` — Add a deterministic test named 'uses the default 120-second attempt timeout' in we:scripts/ci/__tests__/fetch-main-history.test.mjs, using a recording timeout stub and asserting its duration argument with MAIN_FETCH_TIMEOUT_SECONDS unset.
5. `we:scripts/ci/fetch-main-history.sh:115` — Add a named test, 'passes the default 120-second timeout when timeout is available', with a recording timeout stub that asserts the duration is 120 when MAIN_FETCH_TIMEOUT_SECONDS is unset; run it in CI.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8011@7394427712af092c3222213337847604e95f5b86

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
