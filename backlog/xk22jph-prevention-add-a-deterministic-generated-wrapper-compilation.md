---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs", "we:backlog/8773-the-wrapper-generator-keeps-every-attribute-name-as-the-mani.md"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic generated-wrapper compilation gate covering inherited malformed types and unr… (from web-everything/web-everything#8073 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:scripts/gen-wrapper/genWrapper.mjs:275` — Add a deterministic generated-wrapper compilation gate covering inherited malformed types and unresolved type names; parsing alone will not catch unresolved names.
2. `we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs` — Add the named acceptance test to a deterministic React/Vue renderer integration gate, including assertions that attributes do not overwrite element members.
3. `we:backlog/8773-the-wrapper-generator-keeps-every-attribute-name-as-the-mani.md:20` — Add planned cases in web-everything:we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs named `resolves or refuses named attribute types`, `refuses untyped collections without writable fields`, `removes an untyped Vue attribute for false`, and `keeps dropdown options types consistent`; gate card completion on these named cases and their required assertions.
4. `we:backlog/8773-the-wrapper-generator-keeps-every-attribute-name-as-the-mani.md:19` — A check:standards rule that each Acceptance bullet of an open card names a test file and case, or is marked as a decision. Also run the non-ASCII name table over TARGETS and not only React.
5. `we:scripts/gen-wrapper/genWrapper.mjs:275` — Refuse a type text that the new parser cannot read, for attributes, properties and events, with a table test of break-out texts over both targets. Widen A8 on card 8773 to cover explicit and event types.
6. `we:scripts/gen-wrapper/genWrapper.mjs` — Add a deterministic generated-wrapper TypeScript compilation test covering inherited named and malformed types, with explicit rejection or safe fallback assertions.
7. `we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs` — Gate generated wrappers with real React and Vue rendering tests asserting attribute values, unchanged methods, and successful rendering beside read-only properties.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 6 → #5473, finding 8 → #5360.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8073@11365b4d565caa9b0af5f988c49234dafc04ae11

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
