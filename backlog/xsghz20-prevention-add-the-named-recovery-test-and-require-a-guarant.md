---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:docs/agent/merge-queue-switch.md", "we:scripts/merge-ai-prs.mjs", "we:scripts/lib/red-team-result-counts.mjs", "we:scripts/__tests__/merge-ai-prs.test.mjs", "we:scripts/lib/__tests__/red-team-result-counts.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add the named recovery test and require a guarantee-to-test manifest whose referenced test names… (from web-everything/web-everything#8306 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:docs/agent/merge-queue-switch.md:19` — Add the named recovery test and require a guarantee-to-test manifest whose referenced test names are checked by a deterministic gate.
2. `we:scripts/merge-ai-prs.mjs:5185` — Set GH_REPO to localSlug on every --this-repo pass, set before or not, and add a prestage case without ghRepo that checks the GH_REPO value each fake gh call received. A check:standards rule could flag `gh pr` calls in the merge tools that carry neither --repo nor a pinned GH_REPO.
3. `we:scripts/merge-ai-prs.mjs:5186` — Add a prestage case that passes GH_REPO through mainOnlyEnv and checks the --repo of a label create call. More generally, a changed-line mutation check on the merge tools would catch new lines that no test notices.
4. `we:docs/agent/merge-queue-switch.md:17` — Add a drain-merge-strategy case in which the request is merged on GitHub and no enqueue note exists, and expect the follow-up steps to be planned. Name that test next to the sentence.
5. `we:scripts/lib/red-team-result-counts.mjs:19` — Pass `strict` through readFindingClassPolicy and readPlatformPreferences, and add a merge-gate-ci case that breaks each settings file the send-back rule reads, one by one, and expects a hold.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8306@b85e5be8e3daf92fa4282376f8b2c0c401803cab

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
