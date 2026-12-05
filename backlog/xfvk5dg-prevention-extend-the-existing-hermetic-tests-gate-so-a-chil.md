---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/repo-scan-tests.test.mjs", "we:scripts/operations/__tests__/free-scope-io.test.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Prevention — Extend the existing hermetic-tests gate so a child that runs vitest through heavy-admission must… (from web-everything/web-everything#7786 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/repo-scan-tests.test.mjs:580` — Extend the existing hermetic-tests gate so a child that runs vitest through heavy-admission must carry GIT_DIR from a git overlay, or assert that the child's resolved origin/main equals overlay.head.
2. `we:scripts/operations/__tests__/free-scope-io.test.mjs:47` — Add a static check on we:write-executable.mjs: its imports from `node:fs` must be empty, and `execFileSync` must be its only file-writing mechanism.
3. `we:scripts/operations/__tests__/free-scope-io.test.mjs:21` — Add a lint or check:standards rule that test helpers under we:scripts/lib/__tests__/helpers/write-executable.mjs import nothing from node:fs. Alternatively, make the guard a structural assertion (the helper source contains no fs import), so it does not depend on spies.
4. `we:scripts/__tests__/repo-scan-tests.test.mjs:571` — Make we:hermetic-git-overlay.mjs write its shim through writeExecutableSync, or an equivalent child-process writer. Add a check:standards rule that flags writeFileSync followed by chmodSync to an exec mode in test fixtures that are not the sanctioned helper.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7786@c22e0e29ec7666ead80bb6b3fb656620c54986a1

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
