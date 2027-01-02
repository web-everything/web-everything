---
bornAs: xpr8389
kind: story
size: 3
status: open
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/check-standards.mjs", "we:scripts/__tests__/check-standards.test.mjs", "we:scripts/__tests__/check-standards-rules-session-identity.test.mjs"]
dateOpened: "2027-01-02"
tags: [prevention, review, identity]
---

# Prevention — check the repository beside a parsed session PR number

PR #8389's security review found that checking a parsed session's PR number alone accepted another repository's admission with the same number. The admission store now compares both fields. Add a durable standards rule to flag this incomplete identity comparison elsewhere.

## Design

Extend the existing standards scanner and runner. Track direct `parseSessionSlug(...).id` access and a local variable holding its result. When that ID is compared to a PR number, require a repository comparison for the same parsed identity in the same validation path. Resolve internal repository keys through the shared constellation table when comparing to repository slugs. Report the file and line of an incomplete check.

## MVP

Cover direct and optional access, numeric conversion, local aliases, and both comparison operand orders in executable fixtures. Accept complete repository-and-number validation and avoid treating unrelated documentation or test strings as executable checks.

## Acceptance

- [A1] Run `npm run test:unit --` on `we:scripts/__tests__/check-standards-rules-session-identity.test.mjs` (strip the `we:` prefix from the file argument). It passes fixtures rejecting ID-only validation and accepting full identity checks, including the repaired admission store.
- [A2] The scanner is wired into `npm run check:standards`, with a producer-side test showing an ID-only fixture emits a file-and-line finding.

## Non-goals

- [N1] Do not change the session slug grammar, repository aliases, or the admission codec.

## Edge cases

- A matching PR number in a different repository must trigger the rule.
- Optional chaining, `Number(...)`, local aliases and reversed operands must preserve identity tracking.
- A repository check for a different parsed value must not satisfy the rule.
- Documentation, comments and test fixture strings must not create findings.
- An unanalysable validation path must report that limitation instead of claiming coverage.
- Shared state, authentication and state over time: this scanner reads source files and performs no state transitions.

## Test plan

Add focused scanner fixtures and a runner wiring test in the named test file; run that file through `npm run test:unit --` and run scoped standards checks on the implementation files.

## Proof plan

Show the ID-only fixture diagnosed and the full repository-and-number fixture accepted by the same scanner. Pin both direct access and alias forms so deleting repository enforcement makes a named test fail.

## Origin

Owed prevention from web-everything/web-everything#8389, security/security finding 1, review posted 2027-01-02T15:39:15Z. Filed locally for launcher publication because the filing operation's card-branch effect performs Git writes, which this dispatch forbids.
