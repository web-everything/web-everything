---
kind: story
size: 2
status: open
scope: ["we:scripts/review-copy.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7948 (head a4f883675)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7948 (reviewed head `a4f883675add4890214b2697bad7918f250f9f8e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/review-copy.mjs:91` — (failing-input, degraded) Repair checkout re-enables filters, violating the raw-byte guarantee
   - Scenario: Use a head containing '*.txt text eol=crlf' in .gitattributes and an LF-only tracked text file. If that file needs writing, checkout applies the attribute and writes CRLF. The subsequent status check accepts it as clean and the helper reports COPY READY despite different raw bytes. An already-correct cloned file can remain LF, so the same head produces different bytes depending on lane contents. Both paths should produce the promised commit bytes.
   - Class: correctness-in-normal-use (basis: Read-only real-Git probes confirmed that eol=crlf changes blob bytes and that cleaning those changed bytes reproduces the commit's object ID. Code inspection shows attributes are disabled only for refresh, then enabled for checkout and final status; the complete copy operation was not run.)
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
