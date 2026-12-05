---
name: held-cards
description: Hold new backlog cards while the host is busy, and file them all later in one lane and one PR (operator handoff rule 21). Use when you want to file a card but the host is busy or the PR queue is growing ("hold this card", "add to the cards-to-file list", "note a card for later"), to check whether it is quiet enough to file ("can we file the held cards?", "is the host quiet?"), and to file the held list ("file the held cards", "flush cards-to-file"). NOT for a blocking problem (main red, a stuck PR, a daemon down): that is filed and fixed now via `file-item`.
---

# Held cards (rule 21)

While load is high or the PR queue is not draining, do not file cards or open card-only PRs. Hold them in
`~/workspace/.operations/handoff/cards-to-file.md` (override: `WE_HELD_CARDS_PATH`), then file them all at once
when quiet.

## Add

```bash
node scripts/held-cards-io.mjs add --title="<card title>" --body="<why, evidence, ET times>" \
  [--kind=story|task|epic|decision --size=<fib> --scope=we:a.mjs,we:b.mjs --parent=<NNN> --queue=false]
```

It takes the next item number and stamps the time in ET. The structured flags are optional. Give them when you
know them, so filing needs no guessing.
`--queue=false` stores `queue:false` on the item; when it files, `file-item` gets `--queue=false`, so the
card is written but not cleared for the conveyor; clear it later with
`node scripts/conveyor/queue.mjs add <id>`. `false` is the only accepted value.

## Status

```bash
node scripts/held-cards-io.mjs status
```

A held-cards run may file when it is not load-busy (1-minute load under `--max-load`, default 15), the PR count is readable (list not truncated), the open-PR count across the default repos is under `--max-open-prs` (default 20), and, only if `--max-pr-growth` is given, it has not grown by more than that since the last status; with growth on and no earlier snapshot, growth is unknown and does not block; `--blocking` skips this check unchanged.

Filing rechecks status under its filing lock. `QUIET` reports the pending count; `BUSY` reports reasons.
Exit 0 means quiet, otherwise exit 1. Load at or over the limit and a truncated PR list always block filing.

Threshold flags override their environment variables: `--max-load=` / `WE_HELD_CARDS_MAX_LOAD`,
`--max-open-prs=` / `WE_HELD_CARDS_MAX_OPEN_PRS` (integer ≥ 1), and opt-in `--max-pr-growth=` /
`WE_HELD_CARDS_MAX_PR_GROWTH`. Each status saves the current PR count for optional growth checks.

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
node scripts/held-cards-io.mjs file --dry-run     # the plan: which items, with kind and size
node scripts/held-cards-io.mjs file --dry-run --item=612,613
node scripts/held-cards-io.mjs file --item=612,613 --queue=false   # file, but do not clear for the conveyor
node scripts/held-cards-io.mjs file               # refuses when busy
```

With `--item`, it selects exactly the comma-separated positive item numbers in list order and refuses with exit 2, nothing filed, unless every token is well formed (no spaces, signs, decimals or leading zeros), distinct and currently pending; reasons follow token order, with an empty token shown as `""`.

When quiet, without `--item` it files every item not marked `FILED` or `BUILT`. A marker counts only on the item's first line: the
bold `**FILED …**` span it writes at the end of that line, or the word right after a leading bold title
(`N. **Title.** BUILT`). The words in a title (even a title that starts with them), body or later line are ordinary
text and never mark an item done. It uses ONE lane and the sanctioned `file-item`
operation once per item. Then it makes one commit, runs `verify`, opens ONE PR via `open-pr`, marks each item
`FILED <date> as <id>, PR #N` in the list, and releases the lane on success. An item that `file-item` refuses stays
unfiled and is listed as `NOT FILED`.

After `verify`, `file` runs the canonical codex-audit on the card commit. It opens the PR only when the audit says
NOT WEAKENED for that exact commit. It opens the PR for that audited commit only (`open-pr --sha=<sha>`).
Otherwise it stops before pushing the PR branch. By then `file-item` has already attempted to publish each card
to the preservation branch; that publication can fail with a warning and leave the card only in the lane, so the
kept lane is still needed.

`--blocking` skips the quiet check and files every card with `file-item --queue=false`, so a blocking card is written
but not cleared for the conveyor. Use it only under rule 21's exception. Clear one later with
`node scripts/conveyor/queue.mjs add <id>`.

`file --queue=false` files every selected item off the queue for that run. An item files off the queue when
its own field or the run flag says so, or on every `--blocking` run; nothing makes a `queue:false` item queue.
Items without the field queue as before. A held-card `queue` value other than `true` or `false` refuses the
run (exit 2, `item-queue-invalid: N`). Each off-queue item shows `[not queued]` after its dry-run title,
between its id and title on its PR-body line, and `, not queued` inside its FILED marker. Every PR body ends
with `Held-cards queue request: [not queued] = --queue=false; no flag = file-item default.` These record the
filing request, not a reading of the conveyor queue. The default still never queues an epic or a decision.

`mark --pr=<P> --item=<n,...> [--dry-run] [--json] [--repo-root=<dir>]` recovers a held-cards PR that opened
before marking failed. It reads the card id and queue request from each PR-body item line and checks them
against the one new card file whose lead ends with `(Held-card #N from the operator handoff list.)`.
It refuses (exit 2, nothing written) a body without the queue-request line: an older body cannot prove
whether `--queue=false` was passed. Every item must still be pending, with valid queue metadata and the
same title and digest, when it writes, and must bind to its own new card file with a distinct id. It refuses
a PR that changes anything besides held card files (`pr-not-cards-only: P`), a PR whose head changed between
reads (`pr-head-moved: P`), and a card whose text differs from the held item's digest (`item-body-mismatch: N`).
It also refuses duplicate ids across the whole PR (`card-id-twice: <id>`) and any bound id the list already
marks FILED (`card-id-already-marked: <id>`), checked again under the list lock. `mark` does not prove the PR was audited. A failed marking
step prints this command for the items it filed. `--queue` is refused: recovery records the PR's request.
`--json` prints one JSON object on stdout; diagnostics stay on stderr. A GitHub timeout or output overflow
stops recovery without marking; inspect the PR manually and retry `mark` after readable evidence is available.

If the run fails after its first `file-item` call and no PR opened, it keeps the lane. It prints the step that failed,
each filed item as `<num> → <id> (<rel>)`, each item not filed, and the kept lane and holder, then exits 1. The held
list is not marked. Do not run `file` again for those items: a second run files new cards. If the PR opened but marking
failed, it releases the lane and prints the PR number and the filed ids. A release failure is reported separately
and exits 1, preserving the original result and any success output.

Run `file` from a background agent, not the orchestrator's foreground (rule 13). The verify step is long.
