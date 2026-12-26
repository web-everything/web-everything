---
bornAs: xt4lnm8
kind: story
size: 1
status: open
scope: ["plateau-app:tools/live-adapters/usage-totals.mjs", "plateau-app:scripts/live-usage.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Token totals: a day with more names than the reader takes

The nightly job of plateau-app writes every group of a day, and plateau-app:tools/live-adapters/usage-file.mjs takes at most 40 names in one split. A day on which more than 40 listed kinds or projects each had five sessions or more would make the whole file unreadable, and the page would show no totals. Nothing wrong is shown, and no such day has been seen.

## Acceptance

- [A1] **Executable**: a new test in plateau-app:scripts/live-usage.test.mjs, "every nightly file stays readable when a split has more names than fit", makes a day with 41 listed kinds of five sessions each and reads the file back. It fails before this item and passes after it.
- [A2] The groups with the fewest tokens beyond the limit are counted in `Other`, and the sums of the day stay the same.
- [A3] The rule on small groups still holds after that: no group is shown that would single a session out.
- [A4] Writer and reader take the limit from the same constant.

## Non-goals

- [N1] No higher limit for the site.

## Edge cases this change must handle

1. **Untrusted text**: names come only from the approved lists, as today.
2. **Truncated reads**: n/a: the file is written whole.
3. **Shared state files**: the nightly job alone writes the file, as today.
4. **Fail closed**: a file that can't be read shows no totals, as today.
5. **Identity scoping**: n/a: the totals hold no names of people or sessions.
6. **State over time**: a day already written with too many names is made again, or left out by itself; the other days stay readable.
7. **Who wrote it**: n/a.

## Duplicate admission

Found by the review of plateau-app pull request 356; no other card names the token totals.
