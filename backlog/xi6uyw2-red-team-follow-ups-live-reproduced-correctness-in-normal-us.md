---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/secret-scrub.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8341 (head 5d9db8eef)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8341 (reviewed head `5d9db8eef8885e24d770805547aa08bce67ef155`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/secret-scrub.mjs:456` — (failing-input, degraded) An unchanged templated URL makes unrelated edits fail credential scanning.
   - Scenario: Use a baseline consisting of const endpoint = 'https://${host.replace(/x/g, String())}/api'; followed by 2,000 '// padding' lines and 'const count = 1;'. Change only the final counter to 2. introducedCredentials(after, before) returns a url-inline-cred finding on line 1, despite the URL being unchanged and containing no login or password. The regex expression makes parsing uncertain, and the new fingerprint includes the entire remaining file, so an unrelated edit beyond the former bounded range becomes a new credential. The unchanged baseline URL should not block this counter edit.
   - Class: live-reproduced (basis: A read-only Node probe against the checked-out introducedCredentials implementation returned no findings for identical inputs and one url-inline-cred finding for the counter-only edit. check-standards rejects each returned finding.)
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
