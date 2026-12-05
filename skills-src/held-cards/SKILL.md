---
name: held-cards
description: Hold new backlog cards while the host is busy, and file them all later in one lane and one PR (operator handoff rule 21). Use when you want to file a card but the host is busy or the PR queue is growing ("hold this card", "add to the cards-to-file list", "note a card for later"), to check whether it is quiet enough to file ("can we file the held cards?", "is the host quiet?"), and to file the held list ("file the held cards", "flush cards-to-file"). NOT for a blocking problem (main red, a stuck PR, a daemon down): that is filed and fixed now via `file-item`.
---

# Held cards (rule 21)

While load is high or the PR queue is not draining, do not file cards or open card-only PRs. Hold them in
`~/workspace/.operations/handoff/cards-to-file.md` (override: `WE_HELD_CARDS_PATH`), then file them all at once
when quiet, except that a held card over 24 h old files while only the queue is busy (never under high load or an unreadable PR list).

## Add

```bash
node scripts/held-cards-io.mjs add --title="<card title>" --body="<why, evidence, ET times>" \
  [--kind=story|task|epic|decision --size=<fib> --scope=we:a.mjs,we:b.mjs --parent=<NNN>]
```

It takes the next item number and stamps the time in ET. The structured flags are optional. Give them when you
know them, so filing needs no guessing.

## Status

```bash
node scripts/held-cards-io.mjs status
```

A held-cards run may file when it is not load-busy (1-minute load under `--max-load`, default 15), the PR count is readable (list not truncated), the open-PR count across the default repos is under `--max-open-prs` (default 20), and, only if `--max-pr-growth` is given, it has not grown by more than that since the last status; with growth on and no earlier snapshot, growth is unknown and does not block; `--blocking` skips this check unchanged.
Age exception (operator setting heldCards.ageException A, 2026-12-05): when the PR queue is the only reason for BUSY (open PRs at or over `--max-open-prs`, or opted-in growth), `file` files only the selected items whose writer stamp `(held YYYY-MM-DD HH:MM ET)` is strictly older than `--max-held-hours` (default 24, never below 24) and leaves every other item pending; load at or over `--max-load` and a truncated PR list still refuse every item; `status` keeps its exit code (0 only when quiet) and names those items on an `AGED` line; `file --dry-run` does not check the queue, load or PR list, and marks each item with its age as either filing under the age exception only if the PR queue is the only BUSY reason and the load and PR-list checks pass, or filing only when QUIET.

Filing rechecks status under its filing lock. `QUIET` reports the pending count; `BUSY` reports reasons.
Exit 0 means quiet, otherwise exit 1. Load at or over the limit and a truncated PR list always block filing.

Threshold flags override their environment variables: `--max-load=` / `WE_HELD_CARDS_MAX_LOAD`,
`--max-open-prs=` / `WE_HELD_CARDS_MAX_OPEN_PRS` (integer ≥ 1), and opt-in `--max-pr-growth=` /
`WE_HELD_CARDS_MAX_PR_GROWTH`, and `--max-held-hours=` / `WE_HELD_CARDS_MAX_HELD_HOURS` (finite number ≥ 24, default 24; fractions allowed). Each status saves the current PR count for optional growth checks.

## Check before dispatching a held item

```bash
node scripts/held-cards-io.mjs check [--item=63,76] [--all] [--json] [--no-fetch]
```

Read-only and HEURISTIC. Per held item it reads the named paths, symbols and #PRs, looks at `origin/main` and the
merged PR list, and prints `likely-done`, `partly-done` or `not-started` with its evidence. Run it BEFORE you
dispatch a held item: a list goes stale (3 of 5 recent dispatches were already on main). Confirm a `likely-done`
before skipping the item. It never edits the list.

## File

```bash
node scripts/held-cards-io.mjs file --dry-run     # the plan: which items, with kind and size, and per-item age eligibility (conditional; checks neither queue, load nor PR list)
node scripts/held-cards-io.mjs file --dry-run --item=612,613
node scripts/held-cards-io.mjs file               # refuses when busy; when only the queue is busy, files just the items held over 24 h
```

With `--item`, it selects exactly the comma-separated positive item numbers in list order and refuses with exit 2, nothing filed, unless every token is well formed (no spaces, signs, decimals or leading zeros), distinct and currently pending; reasons follow token order, with an empty token shown as `""`.

The dry-run shows, per item, whether it could file under the age exception (only if the PR queue is the only BUSY reason; the preview checks neither queue, load nor PR list).

When quiet, without `--item` it files every item not marked `FILED` or `BUILT`. When only the queue is busy, it files just the aged ones among them; the rest stay pending. A marker counts only on the item's first line: the
bold `**FILED …**` span it writes at the end of that line, or the word right after a leading bold title
(`N. **Title.** BUILT`). The words in a title (even a title that starts with them), body or later line are ordinary
text and never mark an item done. It uses ONE lane and the sanctioned `file-item`
operation once per item. Then it makes one commit, runs `verify`, opens ONE PR via `open-pr`, marks each item
`FILED <date> as <id>, PR #N` in the list, and always releases the lane. An item that `file-item` refuses stays
unfiled and is listed as `NOT FILED`. `--blocking` skips the quiet check; use it only under rule 21's exception.

There is no cooldown: if a PR opens but marking the list fails, those pending items can file again on the next run, including under the age exception. The bound is one PR per run, with no lifetime bound across retries. If every `file-item` call refuses, no PR opens.

Run `file` from a background agent, not the orchestrator's foreground (rule 13). The verify step is long.
