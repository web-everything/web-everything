---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/could-let-somebody-in.mjs", "we:scripts/settings/red-team.json", "we:scripts/lib/review-red-team-history.mjs", "we:backlog/8781-follow-the-imports-of-frontier-ui-s-build-tools-in-the-deplo.md", "we:scripts/lib/__tests__/could-let-somebody-in.test.mjs", "we:scripts/lib/__tests__/review-red-team-history.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add the missing words (jwt, cookie, cors, csp, acl, role, passkey, webauthn, private-key, _header… (from web-everything/web-everything#8106 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/could-let-somebody-in.mjs:18` — Add the missing words (jwt, cookie, cors, csp, acl, role, passkey, webauthn, private-key, `_headers`, `_redirects`, `we:.mcp.json`, `we:GEMINI.md`) to the shared rows with literal KNOWN cases. Extend the existing import-scan test so that any non-script file read by scripts/operations must answer yes or carry a reason.
2. `we:scripts/settings/red-team.json:8` — File a card tied to the first release. Add a check:standards rule that fails when a setting citing an `until release` ruling is still on after a release tag or release setting exists.
3. `we:scripts/lib/review-red-team-history.mjs:14` — Add a parameterized case that calls `redTeamMayHaveBrokenPr` with undefined, 0, negative and NaN PR numbers and an empty history, and expects true.
4. `we:backlog/8781-follow-the-imports-of-frontier-ui-s-build-tools-in-the-deplo.md:42` — Extend the planned acceptance-coverage validation to require an explicit named-test mapping for each behavioral edge-case constraint, including empty inputs.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8106@928a305fb8fb423cf301c3e38e16c765e3ce84f7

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
