---
bornAs: x1jkjjv
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/contexts.vectors.ts"]
dateOpened: "2027-01-01"
tags: []
---

# we:contexts.vectors.ts:126 The new 'repeated characters' address holds each blank or control character only once, so (web-everything#8307)

1. `we:conformance-vectors/contexts.vectors.ts:126` — The new 'repeated characters' address holds each blank or control character only once, so a build that removes one tab, one line feed and one carriage return still passes the whole suite and lets `java<TAB>scr<TAB>ipt:` through.

Operator card follow-up for web-everything/web-everything#8307 (head 3b97ebe199306ff511f4028e3a75a28193fc330a).

Not worse than main (R903): main has no context suite at all: the whole file we:contexts.vectors.ts is new in this request, so no check is lost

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
