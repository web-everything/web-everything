#!/usr/bin/env node
/**
 * @file scripts/conveyor/status-board.mjs
 * @description The CONVEYOR STATUS BOARD (WE #2613, epic #2612) — a compact TEXT mirror of the plateau lane
 *   board, printed on demand. It renders the ONE tick picture that `scripts/readiness/conveyor-state.mjs --json`
 *   already produces (queue · lanes · freeSlots · prs · daemon · idle · health · unshaped · clearedNotReady) into
 *   an ASCII board so an operator can eyeball the whole conveyor at a glance without reading raw JSON. It INVENTS
 *   no state and re-derives no decision — it is a pure formatter over the state object; the routine per-tick
 *   status stays the terse one-liner in the /conveyor skill, and THIS is the fuller on-demand view.
 *
 * PURE-CORE / IO-SHELL SPLIT (mirrored from conveyor-state.mjs): {@link renderBoard} is a PURE
 *   `renderBoard(state) → string` — NO fs / gh / `Date` / `child_process`, deterministic and vitest-testable
 *   against fixtures. The IO shell (the `main()` CLI, gated on direct invocation) shells
 *   `node scripts/readiness/conveyor-state.mjs --json` (inheriting the env, so `CONVEYOR_QUEUE_FILE` still points
 *   the state read at the same session sidecar) and prints the rendered board.
 *
 * DEGRADE GRACEFULLY: a null / partial / missing state never throws — every section reads its slice defensively
 *   and an empty section is OMITTED, so an idle conveyor renders just the header line.
 *
 * MARKER LEGEND — one symbol, one meaning (do not overload a symbol):
 *   ⟳  building    — a lane actively building its item
 *   ◐  preparing   — scope being shaped: a lane still declaring scope, or a cleared item with no predicted scope
 *   ‖  paused      — a lane auto-paused on a scope breach (two lanes drifted onto one path)
 *   ⏸  parked      — held for human review (a lane's PR, or a NEEDS-YOU parked PR)
 *   ⊘  infra-blocked — a lane paused on a degraded OUTSIDE dependency (e.g. GitHub); the conveyor auto-retries
 *   →  ready       — cleared & ready; launches on the next free lane
 *   ⛔  blocked     — cleared but waiting on another item to land
 *   ·  waiting     — cleared but not launchable now (no free lane)
 *   ⚠  attention   — a health warning, or a cleared id that is not a ready build-queue row
 *   🛑  stood-down  — a conveyor fix agent explicitly gave up on this PR (#3296); terminal for the reconciler,
 *                    a human is the intended next step — distinct from an ordinary ⏸ review-park
 *
 * #2660 — an `infra-blocked` lane (an outside dependency is degraded, the conveyor auto-retrying) reads
 *   DISTINCT from a review-park (⏸) and a stall (a ⚠ health warning): its own ⊘ marker, the failure CLASS +
 *   retry attempt + next-retry countdown on its RUNNING row, and — so a widespread outage reads as ONE event,
 *   not N alarms — a single collapsed OUTAGE banner that groups every lane down on the SAME cause.
 *
 * #3296 — a STOOD-DOWN PR reads DISTINCT from an ordinary review-park too, and for the mirror-image reason: a
 *   stand-down changes NO label (`stand-down.mjs`'s own contract — the PR is left exactly as the reviewer left
 *   it), so without this the board's only signal is whatever `review:*` label the PR already carried, and a PR
 *   a fixer already gave up on reads byte-identical to one merely awaiting its first ordinary review pass. An
 *   operator scanning labels/board output alone could miss that the automatic loop has stopped trying and a
 *   human is the one being asked. So a stood-down PR gets its OWN `🛑` marker and its own board section, carved
 *   OUT of the generic NEEDS YOU bucket rather than folded into it.
 */

import { execFileSync } from 'node:child_process';
import { openSync, closeSync, readFileSync, unlinkSync, mkdtempSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { writeAllSync } from '../lib/write-all-sync.mjs';
import { resolveChildTimeoutMs } from '../lib/bounded-child.mjs';

// ── PURE CORE (no fs / gh / Date / child_process — the whole state is passed IN) ─────────────────────────────

/** The one-symbol-one-meaning marker set (see the legend in the file header). */
export const MARKERS = Object.freeze({
  building: '⟳',
  preparing: '◐',
  paused: '‖',
  parked: '⏸',
  infra: '⊘', // #2660 infra-blocked — a lane paused on a degraded outside dependency, auto-retrying
  ready: '→',
  blocked: '⛔',
  waiting: '·',
  attention: '⚠',
  standDown: '🛑', // #3296 — a fix agent explicitly gave up; distinct from an ordinary review-park (⏸)
});

/** #2660 — how the text mirror tells the operator to nudge a retry by hand (the resume affordance). The board
 *  (plateau-app) carries the operable Resume button; the mirror is read-only, so it names the path in words. */
const RESUME_HINT = 'lane board ▸ Resume, or the next tick auto-retries';

/** The review-park labels a PR can carry — a hard human-only gate that surfaces in NEEDS YOU (or, when the PR
 *  also carries the durable stand-down marker — #3296, `pr.stoodDown` — in its own STOOD DOWN section instead;
 *  a stand-down changes no label, so the split happens on `stoodDown`, not on which of these labels is present). */
const REVIEW_LABELS = ['review:human', 'review:pending', 'review:changes'];

const arr = (x) => (Array.isArray(x) ? x : []);
const numKey = (n) => {
  const s = String(n ?? '').trim();
  return /^\d+$/.test(s) ? String(Number(s)) : s.toLowerCase();
};
const hash = (n) => `#${String(n)}`;

/** The first review-park label on a PR's labels (normalized to `[string]`), or null when it carries none. */
function reviewLabelOf(labels) {
  const set = new Set(arr(labels).map(String));
  return REVIEW_LABELS.find((l) => set.has(l)) || null;
}

/**
 * #2660 — the infra-blocked detail on a lane (an OUTSIDE dependency is degraded and the conveyor is
 * auto-retrying), or null. Shape `{ cause, attempt, nextRetrySec, capped }` (#2659 adds `capped` — once the
 * retry-attempt cap is hit, auto-retry is exhausted and a human resumes), read DEFENSIVELY: a partial / absent
 * value (or an empty cause) is "not infra", so the state can fill it incrementally without ever making this
 * renderer throw. The `cause` is the failure CLASS ("GitHub outage").
 * @param {{infra?:{cause?:string, attempt?:number, nextRetrySec?:number, capped?:boolean}}} lane
 * @returns {{cause:string, attempt?:number, nextRetrySec?:number, capped?:boolean}|null}
 */
export function infraOf(lane) {
  const i = lane && typeof lane.infra === 'object' && lane.infra ? lane.infra : null;
  return i && typeof i.cause === 'string' && i.cause ? i : null;
}

/**
 * The state marker for one active lane, derived from the lane row × the PRs (NOT re-derived from raw leases):
 *   paused-breach (a non-empty breach set) ▸ infra-blocked (a degraded outside dependency, auto-retrying) ▸
 *   review-parked (its PR carries a review label) ▸ preparing-scope (leased but no predicted scope declared
 *   yet) ▸ building (the normal case). First match wins. Infra sits just under a local scope-breach (which is
 *   actionable now) but ABOVE a review-park, so a lane paused on GitHub never mis-reads as "held for review".
 * @param {{lease?:string[], breach?:string[], num?:*, infra?:object}} lane
 * @param {Map<string,object>} prByNum  item-num → PR row
 * @returns {'paused'|'infra'|'parked'|'preparing'|'building'}
 */
export function laneMarker(lane, prByNum) {
  if (arr(lane?.breach).length) return 'paused';
  if (infraOf(lane)) return 'infra';
  const pr = lane?.num != null ? prByNum.get(numKey(lane.num)) : null;
  if (pr && reviewLabelOf(pr.labels)) return 'parked';
  if (arr(lane?.lease).length === 0) return 'preparing';
  return 'building';
}

const LANE_STATE_WORD = { building: 'building', preparing: 'preparing-scope', paused: 'paused-breach', parked: 'review-parked', infra: 'infra-blocked' };

/** The human word for the daemon section: the `"unavailable"` sentinel, else resident / absent. */
function daemonWord(daemon) {
  if (daemon === 'unavailable' || daemon == null) return 'unavailable';
  return daemon.resident ? 'resident' : 'absent';
}

/**
 * Render the whole conveyor tick picture into a compact ASCII board. PURE + total: any missing / null / partial
 * slice degrades to an empty section (omitted), never a throw. Sections render only when they have rows.
 * @param {object|null|undefined} state  the `conveyor-state.mjs --json` object
 * @returns {string}
 */
export function renderBoard(state) {
  const s = state && typeof state === 'object' ? state : {};
  const lanes = arr(s.lanes);
  const queue = arr(s.queue);
  const unshaped = arr(s.unshaped);
  const clearedNotReady = arr(s.clearedNotReady);
  const prs = arr(s.prs);
  const health = s.health && typeof s.health === 'object' ? s.health : {};
  const freeSlots = Number.isFinite(s.freeSlots) ? s.freeSlots : 0;

  // item-num → PR row (for the lane-marker join + the NEEDS-YOU section).
  const prByNum = new Map();
  for (const p of prs) if (p?.num != null) prByNum.set(numKey(p.num), p);

  // ── RUNNING: one line per active lane, with its derived state marker. ──
  const laneRows = lanes.map((l) => ({ ...l, marker: laneMarker(l, prByNum) }));

  // ── QUEUE partition: only CLEARED (buildQueued) items that are not yet running. ──
  const unshapedNums = new Set(unshaped.map((u) => numKey(u?.num)));
  const cleared = queue.filter((r) => r?.buildQueued === true);
  const queueRows = [];
  for (const r of cleared) {
    if (unshapedNums.has(numKey(r.num))) {
      queueRows.push({ num: r.num, marker: 'preparing', why: 'preparing scope · author scope: to parallelize' });
    } else if (arr(r.openBlockers).length) {
      queueRows.push({ num: r.num, marker: 'blocked', why: `blocked · waits on ${arr(r.openBlockers).map(hash).join(', ')}` });
    } else if (freeSlots <= 0) {
      queueRows.push({ num: r.num, marker: 'waiting', why: 'no free lane' });
    } else {
      queueRows.push({ num: r.num, marker: 'ready', why: 'ready · will launch' });
    }
  }
  // Cleared ids with NO ready build-queue row (blocked/resolved/typo) — surfaced so a clear never silently vanishes.
  const shownNums = new Set(queueRows.map((r) => numKey(r.num)));
  for (const n of clearedNotReady) {
    if (shownNums.has(numKey(n))) continue;
    queueRows.push({ num: n, marker: 'attention', why: 'cleared-but-not-ready · not a ready build-queue row' });
  }

  // ── NEEDS YOU: parked PRs (a human-only review gate) with the exact action. #3296 — a PR carrying the
  //    durable stand-down marker is split OUT into its own bucket first: it is still a review-labeled PR (a
  //    stand-down changes no label), but it needs a DIFFERENT thing from the operator — takeover, not an
  //    ordinary /review pass — so it must never be folded into the generic parked list. ──
  const parkedAll = prs
    .map((p) => ({ p, label: reviewLabelOf(p?.labels) }))
    .filter((x) => x.label);
  const standDown = parkedAll.filter((x) => x.p?.stoodDown);
  const parked = parkedAll.filter((x) => !x.p?.stoodDown);

  // ── Header counts (each maps to a section; documented so a glance is unambiguous). ──
  const running = laneRows.length; // every active lane is running work (its sub-state shows as a marker below)
  const preparing = unshaped.length; // cleared items with no predicted scope yet — need shaping to parallelize
  // cleared items waiting to launch (ready / blocked / no-lane / not-ready) — the preparing (unshaped) rows are
  // still rendered in QUEUE but counted under `preparing`, never double-counted here.
  const queued = queueRows.filter((r) => r.marker !== 'preparing').length;
  // Both buckets need the operator — the header's ONE needs-you count stays the honest total; the two SECTIONS
  // below are where the distinction (ordinary review vs a fixer that stood down) actually shows up.
  const needsYou = parked.length + standDown.length;
  const total = freeSlots + running; // pool size = free lanes + occupied lanes

  const header =
    `CONVEYOR · ${running} running · ${preparing} preparing · ${queued} queued · ${needsYou} needs-you` +
    ` · ${freeSlots}/${total} lanes free · health ${health.verdict || 'ok'} · daemon ${daemonWord(s.daemon)}`;

  const blocks = [header];

  // ── OUTAGE: #2660 — the single collapsed banner. A widespread outage must read as ONE event, not N alarms,
  //    so every infra-blocked lane is grouped by its failure CAUSE and each cause renders EXACTLY ONE banner
  //    ("outside dependency degraded — N lanes waiting on <cause>") carrying the worst (max) retry attempt,
  //    the soonest (min) countdown, and one resume hint. Placed right under the header so an outage is the
  //    first thing an operator sees. No infra lane → no block (an idle/clean board is untouched). ──
  const infraLanes = laneRows.filter((l) => l.marker === 'infra');
  if (infraLanes.length) {
    const byCause = new Map();
    for (const l of infraLanes) {
      const i = infraOf(l);
      const g = byCause.get(i.cause) ?? { n: 0, attempt: 0, next: Infinity, capped: 0 };
      g.n += 1;
      if (Number.isFinite(i.attempt)) g.attempt = Math.max(g.attempt, i.attempt);
      if (Number.isFinite(i.nextRetrySec)) g.next = Math.min(g.next, i.nextRetrySec);
      if (i.capped) g.capped += 1; // #2659 — an attempt-capped lane is no longer auto-retrying
      byCause.set(i.cause, g);
    }
    const lines = ['OUTAGE'];
    for (const [cause, g] of byCause) {
      // #2659 — when EVERY lane on this cause has hit the attempt cap, auto-retry is exhausted (a human must
      // resume/re-open); until then it is still retrying with a countdown to the soonest retry.
      const exhausted = g.capped === g.n;
      const state = exhausted
        ? `auto-retry exhausted (attempt ${g.attempt}) — resume by hand`
        : `retrying (attempt ${g.attempt}${Number.isFinite(g.next) ? ` · next retry in ${Math.max(0, Math.round(g.next))}s` : ''})`;
      lines.push(`  ${MARKERS.infra} outside dependency degraded — ${g.n} lane${g.n === 1 ? '' : 's'} waiting on ${cause} · ${state}`);
      lines.push(`    resume: ${RESUME_HINT}`);
    }
    blocks.push(lines.join('\n'));
  }

  if (laneRows.length) {
    const lines = ['RUNNING'];
    for (const l of laneRows) {
      const who = l.num != null ? hash(l.num) : l.session ? String(l.session) : '(unclaimed)';
      let extra = '';
      if (l.marker === 'paused') extra = ` (breach on ${arr(l.breach).length} path${arr(l.breach).length === 1 ? '' : 's'})`;
      else if (l.marker === 'infra') {
        // the failure CLASS + retry attempt + next-retry countdown, so an infra pause never reads as a stall.
        // #2659 — once the attempt cap is hit, show "auto-retry exhausted" (a human resumes) instead of a countdown.
        const i = infraOf(l);
        const tail = i.capped
          ? ' · auto-retry exhausted'
          : Number.isFinite(i.nextRetrySec) ? ` · next ${Math.max(0, Math.round(i.nextRetrySec))}s` : '';
        extra = ` (${i.cause} · retry ${Number.isFinite(i.attempt) ? i.attempt : '?'}${tail})`;
      } else if (l.marker === 'parked') {
        const pr = prByNum.get(numKey(l.num));
        if (pr?.prNumber != null) extra = ` (PR #${pr.prNumber}${pr.stoodDown ? ' · stood down' : pr.stoodDown === null ? ' · stand-down unknown' : ''})`;
      }
      lines.push(`  lane-${String(l.lane).padEnd(3)} ${MARKERS[l.marker]} ${who} ${LANE_STATE_WORD[l.marker]}${extra}`);
    }
    blocks.push(lines.join('\n'));
  }

  if (queueRows.length) {
    const lines = ['QUEUE'];
    for (const r of queueRows) lines.push(`  ${hash(r.num).padEnd(8)} ${MARKERS[r.marker]} ${r.why}`);
    blocks.push(lines.join('\n'));
  }

  // ── STOOD DOWN — NEEDS YOU: #3296 — its own section, ahead of the generic NEEDS YOU below, since a fixer
  //    having already given up is the more consequential of the two "needs a human" facts on the board. The
  //    action named is `/finish` (takeover), never `/review` — `stand-down.mjs`'s own comment states that
  //    stand-down is terminal for the reconciler and a human is the intended next step, not another review pass. ──
  if (standDown.length) {
    const lines = ['STOOD DOWN — NEEDS YOU'];
    for (const { p, label } of standDown) {
      const who = p.num != null ? hash(p.num) : `PR #${p.prNumber}`;
      lines.push(`  ${who.padEnd(8)} ${MARKERS.standDown} PR #${p.prNumber} ${label} · a fix agent stood down → /finish ${p.prNumber}`);
    }
    blocks.push(lines.join('\n'));
  }

  if (parked.length) {
    const lines = ['NEEDS YOU'];
    for (const { p, label } of parked) {
      const who = p.num != null ? hash(p.num) : `PR #${p.prNumber}`;
      const unknown = p.stoodDown === null ? ' · stand-down unknown (comments unread)' : '';
      lines.push(`  ${who.padEnd(8)} ${MARKERS.parked} PR #${p.prNumber} ${label}${unknown} → /review ${p.prNumber}`);
    }
    blocks.push(lines.join('\n'));
  }

  // ── FOOTER: health detail when the verdict is not ok, and the daemon note when it is unavailable. ──
  const footer = [];
  if (health.verdict === 'warn') {
    const stalled = arr(health.stalled);
    if (stalled.length) {
      footer.push(
        `${MARKERS.attention} stalled: ` +
          stalled.map((x) => `lane-${x.lane}${x.num != null ? ` ${hash(x.num)}` : ''} (${x.idleS}s idle)`).join(', '),
      );
    }
    const errors = arr(health.errors);
    if (errors.length) footer.push(`${MARKERS.attention} errors: ${errors.join('; ')}`);
  }
  if (s.daemon === 'unavailable') {
    footer.push(`${MARKERS.attention} drain daemon unavailable — escalations still park, but nothing auto-lands until a drain runs`);
  }
  if (footer.length) blocks.push(footer.join('\n'));

  // A wholly-idle board is just the header + one honest note (nothing running, nothing cleared, nothing parked).
  if (blocks.length === 1) blocks.push('(nothing running or cleared for build — conveyor idle)');

  return blocks.join('\n\n') + '\n';
}

// ── IO SHELL (runs only as a CLI — owns the child_process read of the state) ─────────────────────────────────

const HERE = dirname(fileURLToPath(import.meta.url));
const STATE_CLI = resolve(HERE, '..', 'readiness', 'conveyor-state.mjs');

function main() {
  let state;
  // Read the whole tick picture in one call — the SAME single read the /conveyor tick starts from. The child's
  // stdout is redirected to a real FILE (not a pipe): conveyor-state.mjs `process.exit(0)`s right after writing
  // its payload, which TRUNCATES an async write to a bounded ~8 KB pipe (the full JSON is ~23 KB) — a file fd
  // drains synchronously and always lands complete. The env is inherited, so CONVEYOR_QUEUE_FILE still aims the
  // state read at this session's sidecar.
  const tmp = join(mkdtempSync(join(tmpdir(), 'conveyor-board-')), 'state.json');
  try {
    const fd = openSync(tmp, 'w');
    try {
      // #x5n4zn3 — was bare (no timeout): reads the whole conveyor-state tick picture.
      execFileSync('node', [STATE_CLI, '--json'], { stdio: ['ignore', fd, 'pipe'], maxBuffer: 64 * 1024 * 1024, timeout: resolveChildTimeoutMs() * 2, killSignal: 'SIGKILL' });
    } finally {
      closeSync(fd);
    }
    state = JSON.parse(readFileSync(tmp, 'utf8'));
  } catch (e) {
    process.stderr.write(`status-board: could not read conveyor state — ${String(e.message || e).split('\n')[0]}\n`);
    process.exit(1);
  } finally {
    try { unlinkSync(tmp); } catch { /* best-effort cleanup */ }
  }
  writeAllSync(1, renderBoard(state));
  process.exit(0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main();
}
