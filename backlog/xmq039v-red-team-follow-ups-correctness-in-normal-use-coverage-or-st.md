---
kind: story
size: 2
status: open
scope: ["we:scripts/ci/__tests__/ci-secrets.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style, live-reproduced] from web-everything/web-everything#7919 (head 0c27fe97a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7919 (reviewed head `0c27fe97a0d8e6b106ef6374384081f18be50609`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/ci/__tests__/ci-secrets.test.mjs:106` — (edge-case, degraded) Shared job aliases break the one-job mutation assertion
   - Scenario: Add a workflow containing jobs.first anchored as &base with runs-on: ubuntu-latest and an echo step, followed by jobs.second: *base. Both jobs satisfy the runner rule, but assigning doc.jobs.first['runs-on'] changes the shared object for both jobs. The assertion receives two violations instead of one, rejecting a compliant workflow. The mutation must isolate the selected job.
   - Class: correctness-in-normal-use (basis: A read-only Node probe with cached js-yaml 4.3.3 confirmed shared object identity and two violations after dump/load. The repository pins 3.14.2; dependencies were unavailable for running its full suite.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:scripts/ci/__tests__/ci-secrets.test.mjs:102` — (failing-input, degraded) The expanded live check rejects valid YAML indentation
   - Scenario: Add we:new.yml containing "on: push\njobs:\n build:\n runs-on: ubuntu-latest\n steps:\n - run: echo ok\n". The directory-wide live test now includes this compliant workflow, but its job-count regex requires exactly two spaces. match returns null and accessing length throws TypeError. Valid workflow indentation should pass the runner guard.
   - Class: live-reproduced (basis: A read-only Node probe executed the exact split/match/length expression against this input and reproduced TypeError: Cannot read properties of null (reading 'length'). The PR extends this previously presence-list-only assertion to every discovered workflow.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break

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
