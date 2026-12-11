---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/lane-git-hardening-ssh-origin.test.mjs"]
dateOpened: "2026-12-10"
tags: []
---

# Prevention — When a test promises that a hook cannot be used, require it to enable the hook first, for example… (from web-everything/web-everything#7815 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/lane-git-hardening-ssh-origin.test.mjs:103` — When a test promises that a hook cannot be used, require it to enable the hook first, for example by adding a positive-control test where the loader does honour the override. Otherwise drop the test.
2. `we:scripts/lib/__tests__/lane-git-hardening-ssh-origin.test.mjs:76` — Add the named S8 test using a local HTTPS challenge, assert that every request lacks Authorization credentials and that fetching fails, and include it in the required test gate.
3. `we:scripts/lib/__tests__/lane-git-hardening-ssh-origin.test.mjs:155` — Add a named HTTPS challenge test using a locally trusted TLS fixture, asserting absent Authorization headers, nonzero fetch status, and no credential-program execution; include it in the existing test gate.
4. `we:scripts/lib/__tests__/lane-git-hardening-ssh-origin.test.mjs:118` — Review lens: every new test must name a mutation of production code that turns it red. A test whose only subject is the test harness itself should be deleted, not kept.
5. `we:scripts/lib/__tests__/lane-git-hardening-ssh-origin.test.mjs:74` — Assert /terminal prompts disabled/ in assertAnonymous. More generally, a review lens: assertions on a negative guarantee must match output unique to the guarded path.
6. `we:scripts/lib/__tests__/lane-git-hardening-ssh-origin.test.mjs:136` — Review lens: every program-did-not-run assertion needs a matching unhardened control that asserts the same marker exists. For example, add expect(existsSync(marker('askpass'))).toBe(true) to P1, plus an unhardened S5 control.
7. `we:scripts/lib/__tests__/lane-git-hardening-ssh-origin.test.mjs:31` — Resolve git once from the ambient PATH (e.g. `which git` at suite setup) and skip with a clear message if it is missing. Optionally add a lint against hard-coded /usr/bin/<tool> in tests.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7815@fab88f2e014414d81550541a4ce94033064b8605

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
