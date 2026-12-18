/** Replay the log probe, episode core and persisted event publisher with simulated time only. */
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, readFileSync, renameSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { probeDaemonLogs, probeLoggedSmells, persistLoggedSmellEvents, healthDir } from '../../health-watch.mjs';
import { runHealthTick } from '../../health-watch-core.mjs';
import smell from '../../health-smells/logged-smell-persisting.mjs';

export default {
  id: 'logged-smell-persisting-event',
  title: 'persisting logged smells survive restart and outage with one event per episode',
  card: 'SMELL-EMIT-EVENT',
  fixedBy: { sha: 'pending', where: 'scripts/conveyor/health-smells/logged-smell-persisting.mjs' },
  fixPresent: { marker: 'parseLoggedSmells' },
  async run({ log, tmpRoot = tmpdir() } = {}) {
    const root = mkdtempSync(join(tmpRoot, 'logged-smell-replay-'));
    const stateRoot = join(root, 'state'), logsDir = join(root, 'logs'), drainLogDir = join(root, 'drain');
    const stateDir = healthDir(stateRoot), statePath = join(stateDir, 'state.json'), eventsPath = join(root, 'events.jsonl');
    for (const path of [stateDir, logsDir, drainLogDir]) mkdirSync(path, { recursive: true });
    writeFileSync(join(drainLogDir, 'daemon.log'), '');
    const t0 = Date.parse('2026-12-07T00:00:00Z'), minute = 60_000;
    const key = 'logged-smell-persisting::drain:enqueue-not-entering:#7747';
    const violations = [];
    let retryAt, reservedEventId, recovered = false;
    const check = (condition, message) => { if (!condition) violations.push(message); };
    const readState = () => existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {};
    const events = () => existsSync(eventsPath) ? readFileSync(eventsPath, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
    const persist = state => { writeFileSync(`${statePath}.tmp`, JSON.stringify(state)); renameSync(`${statePath}.tmp`, statePath); };
    try {
      for (let elapsed = 0; elapsed <= 16 * 60; elapsed += elapsed >= 360 && !recovered ? 1 : 10) {
        const now = t0 + elapsed * minute;
        if ((elapsed <= 420 || elapsed >= 600) && elapsed % 30 === 0) {
          appendFileSync(join(drainLogDir, 'daemon.log'), `${new Date(now).toISOString()} enqueue: SMELL enqueue-not-entering — #7747 repeated\n`);
        }
        if (elapsed === 390) renameSync(drainLogDir, `${drainLogDir}.held`);
        if (elapsed === 410) renameSync(`${drainLogDir}.held`, drainLogDir);
        const prev = readState();
        const logs = probeDaemonLogs(logsDir, prev.cursors);
        const drainLogs = probeDaemonLogs(drainLogDir, prev.loopCursors, { only: ['daemon'] });
        const probe = probeLoggedSmells({ logsDir, drainLogDir, now, subjects: prev.loggedSmells, logs, drainLogs });
        const result = runHealthTick(prev, { loggedSmells: probe }, [smell], now);
        const state = { ...result.state, cursors: { ...prev.cursors, ...logs.cursors }, loopCursors: { ...prev.loopCursors, ...drainLogs.cursors } };
        let writes = 0;
        try {
          await persistLoggedSmellEvents(state, { fixture: true, env: { WE_DAEMON_EVENTS: eventsPath }, now: () => new Date(now),
            persist: next => {
              if (elapsed === 360 && ++writes === 2) throw new Error('replay-crash-after-append');
              persist(next);
            }, log: message => log?.(message) });
        } catch (error) {
          if (elapsed !== 360 || error.message !== 'replay-crash-after-append') throw error;
        }
        const saved = readState(), count = events().length;
        if (elapsed < 360) check(count === 0 && !saved.episodes[key], `premature episode/event at ${elapsed}`);
        if (elapsed === 360) {
          const reserved = Object.values(saved.loggedSmellOutbox).find(e => e.episodeKey === key);
          check(count === 1 && reserved?.status === 'pending', 'crash did not leave one reserved event');
          retryAt = reserved?.nextAttemptAt;
          reservedEventId = reserved?.eventId;
          check(Number.isSafeInteger(retryAt) && retryAt > now, 'crash did not save a future retry deadline');
        }
        if (elapsed > 360 && now < retryAt) {
          const reserved = saved.loggedSmellOutbox[reservedEventId];
          check(count === 1 && reserved?.status === 'pending' && reserved.attempts === 1 && reserved.nextAttemptAt === retryAt,
            `restart retried before saved deadline at ${elapsed}`);
        }
        if (now === retryAt) {
          check(count === 1 && saved.loggedSmellOutbox[reservedEventId]?.status === 'published', 'restart did not deduplicate at saved retry deadline');
          recovered = true;
        }
        if (elapsed === 390 || elapsed === 400) check(saved.episodes[key]?.status === 'open', 'outage closed episode');
        if (elapsed === 540) check(saved.episodes[key]?.cleanStreak === 1, 'quiet boundary did not start clean streak');
        if (elapsed === 550) check(!saved.episodes[key] && count === 1, 'two observed clean ticks did not close');
      }
      const state = readState(), rows = events();
      check(recovered, 'saved retry deadline was not exercised');
      check(rows.length === 2 && new Set(rows.map(row => row.detail.eventId)).size === 2, 'expected two distinct events');
      check(state.history.filter(ep => ep.key === key && ep.status === 'closed').length === 1, 'expected one closed episode');
      check(state.episodes[key]?.status === 'open', 'expected one open episode');
      return { violations, events: rows, episodes: Object.values(state.episodes), history: state.history };
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
  judge(report) { return report.violations; },
};
