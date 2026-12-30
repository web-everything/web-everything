---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/fui-snapshot.test.mjs", "we:scripts/fetch-fui-snapshot.mjs", "we:scripts/lib/fui-snapshot.mjs", "we:.github/workflows/fui-snapshot.yml", "we:scripts/__tests__/fetch-fui-snapshot.test.mjs", "we:scripts/lib/__tests__/fui-snapshot.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Keep a parameterized findSnapshot test for both identical and behind in the automated test gate. (from plateauapp/plateau-app#390 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/fui-snapshot.test.mjs` — Keep a parameterized findSnapshot test for both `identical` and `behind` in the automated test gate.
2. `we:scripts/fetch-fui-snapshot.mjs:104` — Add a CLI case to we:scripts/lib/fui-snapshot.test.mjs with an archive over the limit (for example more than 20,000 empty entries, or a fake `unzip` on PATH that reports large totals). Assert the refusal reason and that `unzip -q` was never called. For the class: a mutation check in CI over the refusal lines of the snapshot downloader.
3. `we:scripts/lib/fui-snapshot.mjs:46` — Add a `.GIT` row to the 'rejects extracted .git metadata' table and a findSnapshot row where the run answer carries another id. The same mutation check over refusal lines would find both without a reader.
4. `we:.github/workflows/fui-snapshot.yml:83` — In we:scripts/lib/pin-on-main.mjs, read git/ref/heads/main first and compare with that commit id, with a named test for it. Add a check:standards rule that refuses `compare/main...` in scripts and workflows.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#390@66a7dfaad71a99f317eb549e4d2a692fae2eacc2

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
