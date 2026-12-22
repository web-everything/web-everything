---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/heavy-admission.mjs", "we:scripts/lib/verify-remote-routing.mjs", "we:scripts/readiness/__tests__/heavy-admission-remote.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs", "we:scripts/lib/__tests__/verify-remote-routing.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Add a parametrized test asserting that every argv decideRemote places remote under heavy-default… (from web-everything/web-everything#7906 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/heavy-admission.mjs:866` — Add a parametrized test asserting that every argv decideRemote places remote under heavy-default passes isAllowedCommand(normalizeRemoteArgv(argv)). Better, have heavyRemoteKind return null for shapes the allowlist refuses.
2. `we:scripts/readiness/heavy-admission.mjs:260` — When a card changes a policy default, require an activation step that prints the effective value and source on the host (formatAdmissionPolicy) and files the preference flip if the platform overrides it.
3. `we:scripts/lib/verify-remote-routing.mjs:237` — Add an H10 case with 10 or more test-file targets, one of which spawns git inside the temp checkout, and assert remote:false with needsGit. A mutation check on changed lines would catch this class.
4. `we:scripts/lib/verify-remote-routing.mjs:237` — Add an H10 case that calls decidePhaseRemote with a git-spawning test file present only under the passed cwd, at load above the threshold, and asserts needsGit:true and zero health checks. For the class, a changed-line mutation gate that drops each newly added call argument and requires a named test to redden.
5. `we:scripts/readiness/heavy-admission.mjs:306` — Add a parameterized validation test asserting platform provenance for every accepted remote mode, including the default.
6. `we:scripts/readiness/__tests__/heavy-admission-remote.test.mjs` — Add a parameterized resolver test for every accepted mode that asserts explicit platform provenance as well as the resolved value; this deterministically catches rejection masked by defaults.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7906@c55bfe308570d438ad1b0d80d5c82fb9b9a3f0d6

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
