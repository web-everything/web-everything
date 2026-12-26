---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/deploy-access.test.mjs", "we:scripts/wip-postdeploy-smoke-publish.mjs", "we:.github/workflows/deploy.yml", "we:scripts/__tests__/wip-postdeploy-smoke-publish.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Extend the named test with independently failing responses from each address under both unset representat… (from plateauapp/plateau-app#350 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/deploy-access.test.mjs` — Extend the named test with independently failing responses from each address under both unset representations, and require it in CI.
2. `we:scripts/deploy-access.test.mjs` — Add deterministic assertions rejecting redirect-following flags on every LOCK request, with ACCESS_TEAM_HOST set and unset, and require them in CI.
3. `we:scripts/wip-postdeploy-smoke-publish.mjs:62` — Add a named case to 'the post-deploy smoke publish' in we:wip-publish-answers.test.ts: a local server answers 200 with a page and the script must exit 1. Running one shared table of answers against both publishOnce and the script would cover the whole class.
4. `we:.github/workflows/deploy.yml:321` — Make the stand-in curl in we:scripts/deploy-access.test.mjs fail on `-L`/`--location` (or on any flag it does not model), so every step run through it is covered.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#350@a1142f429764a149b809feb0fb2e1aa7dfa653e0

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
