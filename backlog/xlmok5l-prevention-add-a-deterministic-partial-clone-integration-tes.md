---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/probation-build-run.mjs", "we:scripts/operations/deliver-item-wrapper.mjs", "we:scripts/lib/lane-git-hardening.mjs", "we:scripts/operations/__tests__/probation-build-run.test.mjs", "we:scripts/operations/__tests__/deliver-item-wrapper.test.mjs", "we:scripts/lib/__tests__/lane-git-hardening.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic partial-clone integration test covering an uncached blob with lazy fetch both… (from web-everything/web-everything#8273 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/probation-build-run.mjs:912` — Add a deterministic partial-clone integration test covering an uncached blob with lazy fetch both unspecified and explicitly forbidden.
2. `we:scripts/operations/deliver-item-wrapper.mjs:914` — Parameterize the named test to accept exactly 40 and 64 hexadecimal characters and reject surrounding and intermediate lengths.
3. `we:scripts/lib/lane-git-hardening.mjs:603` — Add user.signingkey to the lane settings a launcher refuses, and add a table test that plants every signing-choice key in the lane with the account silent on it, for both the openpgp and ssh formats.
4. `we:scripts/lib/lane-git-hardening.mjs:818` — Run the PLANTED table in the own-git tests over both scopes, local and --worktree with extensions.worktreeConfig set.
5. `we:scripts/lib/lane-git-hardening.mjs:804` — Use a table test with one row for each alternative in LAUNCHER_REFUSED_KEY_RE, asserting that laneSettingsRefusal names the key.
6. `we:scripts/operations/probation-build-run.mjs:1057` — Add a runner-push case whose stand-in verify step writes credential.helper into the lane, then assert that open-pr does not start.
7. `we:scripts/operations/deliver-item-wrapper.mjs:619` — Add a deliverItem resume test with a recorded runBase that differs from the lane's origin/main, and assert that the merge-base and diff calls use the recorded commit.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8273@703362c3824d1c1efef2cf748d86f868744f1056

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
