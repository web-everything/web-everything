/** Persistent log-only SMELL sightings. All helpers are deterministic and perform no IO. */
import { createHash } from 'node:crypto';

const OPEN = new Set(['open', 'flapping']);
const active = (episodes, subject) => OPEN.has(episodes?.[`logged-smell-persisting::${subject}`]?.status);

export function parseLoggedSmells(text, source, tickAtMs) {
  if (!Number.isSafeInteger(tickAtMs)) throw new Error('logged-smells-invalid-clock');
  const records = [], skipped = { malformed: 0, future: 0 };
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const stripped = raw.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x1f\x7f-\x9f]/g, '');
    const marker = /\bSMELL(?:\s+(.*)|$)/.exec(stripped);
    if (!marker) continue;
    const match = /^([a-z][a-z0-9-]*(?: +[a-z][a-z0-9-]*)*)(?= *—|:|$)(.*)$/.exec(marker[1] ?? '');
    if (!match) { skipped.malformed++; continue; }
    let atMs = tickAtMs;
    const stamp = /^(\d{4}-\S+)/.exec(stripped)?.[1];
    if (stamp) {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(stamp) || !Number.isSafeInteger(Date.parse(stamp))) {
        skipped.malformed++; continue;
      }
      const [year, month, day] = stamp.slice(0, 10).split('-').map(Number);
      const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
      const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
      if (!days || day < 1 || day > days) { skipped.malformed++; continue; }
      atMs = Date.parse(stamp);
    }
    if (atMs > tickAtMs + 300_000) { skipped.future++; continue; }
    const ref = /(?:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?#\d+\b/.exec(match[2])?.[0] ?? '-';
    records.push({ atMs, source, smellId: match[1].trim().replace(/ +/g, '-'), ref,
      line: stripped.slice(0, 200), lineHash: createHash('sha256').update(stripped).digest('hex').slice(0, 12) });
  }
  return { records, skipped };
}

const plain = value => value !== null && typeof value === 'object'
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const stamp = (value, max = Infinity) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const sourceOf = subject => /^(.*):([^:]+):([^:]+)$/.exec(subject)?.[1];
const quietBase = mem => Math.max(mem.lastAt, mem.recoveredAt ?? mem.lastAt);
const positive = (value, fallback) => Number.isFinite(value) && value > 0 ? value : fallback;

/** Overlap is reusable: inspecting one record never consumes another record's discount. */
export function heldWithin(intervals, a, b) {
  if (b <= a) return 0;
  return intervals.reduce((total, [from, to]) => total + Math.max(0, Math.min(to, b) - Math.max(from, a)), 0);
}

export function foldLoggedSmells(prev, sourceResults, nowMs, cfg) {
  if (!stamp(nowMs)) throw new Error('logged-smells-invalid-clock');
  const warnings = [], subjects = {}, sources = {}, invalidSources = new Set();
  const skipped = { malformed: 0, future: 0, stale: 0, capped: 0, invalidMemory: 0 };
  const quietMs = positive(cfg.loggedSmellQuietMs, 7_200_000);
  for (const [name, fallback] of [['loggedSmellQuietMs', 7_200_000], ['loggedSmellPersistMs', 21_600_000]])
    if (positive(cfg[name], fallback) !== cfg[name]) warnings.push(`logged-smells: invalid ${name}; using default ${fallback}`);
  const max = nowMs + 300_000;
  if (prev !== undefined && !plain(prev)) skipped.invalidMemory++;
  for (const [key, mem] of Object.entries(plain(prev) ? prev : {})) {
    const source = sourceOf(key);
    if (!source || !plain(mem) || mem.source !== source
      || !stamp(mem.firstAt, max) || !stamp(mem.lastAt, max) || mem.firstAt > mem.lastAt
      || !Number.isSafeInteger(mem.sightings) || mem.sightings <= 0
      || !Array.isArray(mem.lastHashes) || (!mem.lastHashes.length && mem.recoveredAt === undefined)
      || !mem.lastHashes.every(hash => typeof hash === 'string' && /^[a-f0-9]{12}$/.test(hash))
      || typeof mem.lastLine !== 'string' || mem.lastLine.length > 200
      || (mem.recoveredAt !== undefined && !stamp(mem.recoveredAt, max))) { skipped.invalidMemory++; continue; }
    subjects[key] = { ...mem, lastHashes: [...mem.lastHashes] };
  }
  const history = cfg.sourceHistory;
  if (history !== undefined && !plain(history)) skipped.invalidMemory++;
  const names = new Set([...Object.keys(sourceResults ?? {}), ...Object.keys(plain(history) ? history : {}),
    ...Object.values(subjects).map(mem => mem.source)]);
  for (const [key, ep] of Object.entries(cfg.episodes ?? {}))
    if (key.startsWith('logged-smell-persisting::') && OPEN.has(ep.status)) {
      const source = sourceOf(key.slice('logged-smell-persisting::'.length));
      if (source) names.add(source);
    }
  for (const source of names) {
    const entry = plain(history) ? history[source] : undefined;
    const valid = plain(entry) && stamp(entry.checkedAt, max) && Array.isArray(entry.held) && entry.held.length <= 64
      && entry.held.every((pair, i) => Array.isArray(pair) && pair.length === 2
        && stamp(pair[0], max) && stamp(pair[1], max) && pair[0] < pair[1]
        && (!i || entry.held[i - 1][1] <= pair[0]));
    if (!valid) {
      invalidSources.add(source);
      if (entry !== undefined) skipped.invalidMemory++;
      sources[source] = { checkedAt: nowMs, held: [] };
    } else sources[source] = { checkedAt: entry.checkedAt, held: entry.held.map(pair => [...pair]) };
    const result = sourceResults?.[source];
    if (result !== undefined) {
      const next = sources[source];
      const from = Math.max(next.checkedAt, nowMs - 1_200_000);
      if (valid && result?.ok !== true && from < nowMs) {
        const last = next.held.at(-1);
        if (last && last[1] >= from) last[1] = Math.max(last[1], nowMs);
        else next.held.push([from, nowMs]);
      }
      next.checkedAt = nowMs;
    }
  }
  // Recover before folding: a lost outage history must cost a fresh quiet period.
  for (const [key, ep] of Object.entries(cfg.episodes ?? {})) {
    if (!key.startsWith('logged-smell-persisting::') || !OPEN.has(ep.status)) continue;
    const subject = key.slice('logged-smell-persisting::'.length), source = sourceOf(subject);
    if (!source) continue;
    if (!subjects[subject]) subjects[subject] = { source,
      firstAt: stamp(ep.openedAt) ? Math.min(ep.openedAt, nowMs) : nowMs,
      lastAt: nowMs, lastHashes: [], sightings: 1, lastLine: '', recoveredAt: nowMs };
    else if (invalidSources.has(source)) subjects[subject].recoveredAt = nowMs;
  }
  for (const mem of Object.values(subjects)) {
    delete mem.held; delete mem.degraded;
    const result = sourceResults?.[mem.source];
    if (result?.ok !== true) mem.held = true;
    else if (result.skipped?.malformed > 0) mem.degraded = true;
  }
  for (const [source, result] of Object.entries(sourceResults ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    if (result?.ok !== true) continue;
    if (!Array.isArray(result.records)) throw new Error(`logged-smells-malformed-source: ${source}`);
    skipped.malformed += result.skipped?.malformed ?? 0;
    skipped.future += result.skipped?.future ?? 0;
    for (const record of [...result.records].sort((a, b) => a.atMs - b.atMs || a.lineHash.localeCompare(b.lineHash))) {
      const { atMs, smellId, ref, lineHash, line } = record;
      const subject = `${source}:${smellId}:${ref}`;
      let mem = subjects[subject];
      if (mem && (atMs < mem.lastAt || (atMs === mem.lastAt && mem.lastHashes.includes(lineHash)))) { skipped.stale++; continue; }
      if (!mem && Object.keys(subjects).length >= 200) {
        const evict = Object.keys(subjects).filter(s => !active(cfg.episodes, s))
          .sort((a, b) => subjects[a].lastAt - subjects[b].lastAt || a.localeCompare(b))[0];
        if (!evict) { skipped.capped++; continue; }
        delete subjects[evict];
      }
      const base = mem && quietBase(mem);
      if (!mem || (atMs - base) - heldWithin(sources[source].held, base, atMs) >= quietMs)
        mem = subjects[subject] = { source, firstAt: atMs, lastAt: atMs, lastHashes: [], sightings: 0, lastLine: line };
      mem.lastHashes = atMs === mem.lastAt ? [...mem.lastHashes, lineHash].sort() : [lineHash];
      mem.lastAt = atMs; mem.sightings++; mem.lastLine = line;
      if (result.skipped?.malformed > 0) mem.degraded = true;
    }
  }
  for (const [subject, mem] of Object.entries(subjects)) {
    const base = quietBase(mem);
    if (!mem.held && !mem.degraded && nowMs - base - heldWithin(sources[mem.source].held, base, nowMs) >= quietMs
      && !active(cfg.episodes, subject)) delete subjects[subject];
  }
  for (const [source, history] of Object.entries(sources)) {
    const values = Object.values(subjects).filter(mem => mem.source === source);
    if (values.length) {
      const earliest = Math.min(...values.map(mem => mem.lastAt));
      history.held = history.held.filter(([, to]) => to > earliest);
    }
    while (history.held.length > 64) history.held.splice(0, 2, [history.held[0][0], history.held[1][1]]);
  }
  return { subjects, sources, skipped, warnings };
}

export default {
  id: 'logged-smell-persisting', scope: 'host', cadence: 'every-tick', probes: ['loggedSmells'],
  openAfter: 1, closeAfter: 2, severity: 'medium', action: 'alert', notify: 'never',
  evaluate(_probes, { loggedSmells, now, config, episodes }) {
    const persistMs = positive(config.loggedSmellPersistMs, 21_600_000), quietMs = positive(config.loggedSmellQuietMs, 7_200_000);
    return Object.entries(loggedSmells.subjects).flatMap(([subject, mem]) => {
      if (mem.held && !active(episodes, subject)) return [];
      const age = mem.lastAt - mem.firstAt;
      const base = quietBase(mem);
      const quiet = now - base - heldWithin(loggedSmells.sources[mem.source].held, base, now) >= quietMs;
      const carried = active(episodes, subject) && (mem.held || mem.degraded || (mem.recoveredAt !== undefined && !quiet));
      return [{ subject, breach: carried || (age >= persistMs && !quiet),
        ...(carried ? { carried: true } : {}),
        measure: { source: mem.source, firstAt: mem.firstAt, lastAt: mem.lastAt, sightings: mem.sightings, ageMin: age / 60_000, line: mem.lastLine },
        summary: `${subject} logged SMELL for ${Math.floor(age / 60_000)} min${mem.held ? ' (source unavailable; held)' : ''}`,
        recommendation: `owner: ${mem.source}; orchestrator runs the stuck-PR trace on the PR first` }];
    });
  },
};
