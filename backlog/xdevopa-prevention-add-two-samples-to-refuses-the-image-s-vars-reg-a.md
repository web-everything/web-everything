---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add two samples to refuses the image %s: {{ vars.REG }}/alpine@digest and alpine@digest with one… (from web-everything/web-everything#8010 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/deploy-security.test.mjs:154` — Add two samples to `refuses the image %s`: `${{ vars.REG }}/alpine@<digest>` and `alpine@<digest>` with one extra hex character. For the class: a mutation check on the allowlist regexes in security tests that drops each anchor and requires a red test.
2. `we:scripts/__tests__/deploy-security.test.mjs:136` — Add a sample to `puts nothing from the file in an image message`: a service map with `env: { TOKEN: "made up value" }` and no `image`. For the class: assert the exact full message in `refuses to read %s`, since `toThrow` with a string only checks that it is contained.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8010@d2fa391c21aee41881fa22d967fa3d7f1a5d7cd4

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
