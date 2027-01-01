---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/publish-contracts.yml", "we:.github/workflows/release-please.yml"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — In the two limit cases, also assert that RUNNER_TEMP/published does not exist after the run, or t… (from web-everything/web-everything#8330 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/publish-contracts.yml:348` — In the two limit cases, also assert that $RUNNER_TEMP/published does not exist after the run, or that the noted tar calls hold no -x.
2. `we:.github/workflows/release-please.yml:17` — Keep NPM_TOKEN only as a secret of the environment npm-publish, limited to release tags with a required reviewer, and delete the old tag or its access to the token. File a card for it, with a settings check that no repository-level NPM_TOKEN exists.
3. `we:.github/workflows/publish-contracts.yml:79` — A scheduled settings check with an admin-read credential that fails when the tag rule excepts anyone but the admin role; file it as a card.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8330@8c062ad882533530b62fc38069d781f0a378126b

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
