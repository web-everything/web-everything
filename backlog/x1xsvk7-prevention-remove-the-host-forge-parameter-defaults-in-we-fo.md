---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/verify-remote-routing.mjs", "we:scripts/readiness/remote-exec.mjs", "we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/__tests__/heavy-admission-remote.test.mjs", "we:scripts/lib/__tests__/verify-remote-routing.test.mjs", "we:scripts/readiness/__tests__/remote-exec.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Remove the host='forge' parameter defaults in we:forge-remote-health.mjs and we:forge-telemetry.m… (from web-everything/web-everything#7572 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/verify-remote-routing.mjs:242` — Remove the host='forge' parameter defaults in we:forge-remote-health.mjs and we:forge-telemetry.mjs, or derive them from DEFAULT_REMOTE_HOSTS[0].alias. Add a check:standards rule banning a literal 'forge' host default, plus a test that the preflight host equals the dispatch host.
2. `we:scripts/readiness/remote-exec.mjs:1855` — Leave host undefined in parseArgs and parsePresyncArgs so the configured list decides. Add a lint rule banning host:'forge' literals, and a test that the no-flag CLI dispatches to DEFAULT_REMOTE_HOSTS[0].alias.
3. `we:scripts/readiness/heavy-admission.mjs:256` — In loadAdmissionPolicy, disable remote when the selected preferences file is unreadable or missing, or its heavyAdmission or remote block is not an object. Pin this with a table test over {canonical, redirected} x {missing, corrupt, non-object block}.
4. `we:scripts/readiness/heavy-admission.mjs:256` — Add a table test over `loadAdmissionPolicy` for each preference source (canonical, redirected) crossed with each failure (missing, torn, non-object `heavyAdmission` or `remote`), asserting `enabled === false`. Then make a failed or malformed selected-file read disable remote.
5. `we:scripts/readiness/__tests__/heavy-admission-remote.test.mjs` — Add a vitest setup guard that makes `defaultExec` refuse `ssh` and any remote-host `rsync` under test unless a test explicitly opts in.
6. `we:scripts/readiness/heavy-admission.mjs:108` — Add a deterministic loader test injecting a canonical-preferences read failure and asserting local execution with no remote IO.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7572@7d55721b3ac81371736f886751db3b4f1c3ecfc2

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
