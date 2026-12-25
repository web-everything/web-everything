---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/fetch-fui-snapshot.mjs", "we:.github/workflows/fui-snapshot.yml", "we:scripts/__tests__/fetch-fui-snapshot.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add CLI tests to we:scripts/lib/fui-snapshot.test.mjs that exceed each limit and assert extraction never… (from plateauapp/plateau-app#324 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/fetch-fui-snapshot.mjs:69` — Add CLI tests to we:scripts/lib/fui-snapshot.test.mjs that exceed each limit and assert extraction never starts and output remains absent; verify that bypassing the rejection makes both named tests fail.
2. `we:scripts/fetch-fui-snapshot.mjs:87` — Add a deterministic CLI test to we:scripts/lib/fui-snapshot.test.mjs whose download fixture populates the destination after the initial check, then assert failure, unchanged sentinel contents, and absence of published snapshot files.
3. `we:scripts/fetch-fui-snapshot.mjs:69` — Add a CLI case to we:fui-snapshot.test.mjs whose zip exceeds a limit (for example a highly compressible payload just over expandedBytes, or a stub `unzip` on the fixture PATH reporting oversized totals), asserting exit 1, the limit message and no output folder. As a class gate, run a small mutation check over the `die(` guards in the fetch script and require a failing test for each.
4. `we:scripts/fetch-fui-snapshot.mjs:87` — Add two CLI cases: --out already holds a file, and --out gains a file during the download (the stub `gh` can write it). Assert exit 1, the file unchanged and no leftover work folder. The same mutation check over the fetch script's guards would catch this class.
5. `we:.github/workflows/fui-snapshot.yml:7` — Add a rule to we:scripts/ci-secrets.test.mjs listing exactly which workflows may reference FUI_READ_TOKEN, shrinking as the migration proceeds; until it is down to one, word the header as the target state.
6. `we:scripts/fetch-fui-snapshot.mjs` — Add the named deterministic CLI test, using the download fixture to populate the destination before publication and asserting that its contents survive unchanged.
7. `we:scripts/fetch-fui-snapshot.mjs` — Add deterministic CLI tests for excessive expanded bytes and entry counts, with assertions that extraction never starts; include them in the required test gate.
8. `we:scripts/fetch-fui-snapshot.mjs` — Add a deterministic CLI fixture that populates the output during download and verifies refusal, file preservation, and temporary-directory cleanup in the required test gate.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#324@864dcad7da4083531037dd3473173208378a8cc1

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
