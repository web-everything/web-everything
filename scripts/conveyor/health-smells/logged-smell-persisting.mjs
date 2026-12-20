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
const entries = value => plain(value) ? Object.entries(value) : [];
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const time = (value, now) => nonnegative(value) && value <= now + 300_000;
const parts = subject => {
  if (typeof subject !== 'string') return null;
  const last = subject.lastIndexOf(':'), middle = subject.lastIndexOf(':', last - 1);
  const result = [subject.slice(0, middle), subject.slice(middle + 1, last), subject.slice(last + 1)];
  return middle > 0 && result.every(Boolean) ? result : null;
};

export const LOGGED_SMELL_RETRY_BASE_MS = 600_000;
export function loggedSmellEventId(episodeKey, openedAt) {
  return createHash('sha256').update(`${episodeKey}|${openedAt}`).digest('hex').slice(0, 16);
}

/** The base saved only these four fields, under the episode key. Never infer its opening time from a log sighting. */
function migrateLegacyReservation(key, entry, state, now) {
  const subject = key.startsWith('logged-smell-persisting::') ? key.slice('logged-smell-persisting::'.length) : '';
  const legacy = parts(subject) && plain(entry) && Object.keys(entry).length === 4
    && Object.keys(entry).every(field => ['eventId', 'status', 'attempts', 'payload'].includes(field))
    && typeof entry.eventId === 'string' && /^[a-f0-9]{16}$/.test(entry.eventId)
    && ['pending', 'published'].includes(entry.status) && nonnegative(entry.attempts)
    && plain(entry.payload) && entry.payload.kind === 'smell-persisting' && plain(entry.payload.detail)
    && entry.payload.detail.eventId === entry.eventId && entry.payload.detail.subject === subject
    && typeof entry.payload.detail.episode === 'string' && entry.payload.detail.episode.trim();
  if (!legacy) return { key, entry };
  const episodes = [...entries(state.episodes).map(([, ep]) => ep), ...(Array.isArray(state.history) ? state.history : [])]
    .filter(ep => plain(ep) && ep.key === key && ep.smell === 'logged-smell-persisting'
      && ep.subject === subject && ep.id === entry.payload.detail.episode);
  const openedTimes = new Set(episodes.map(ep => ep.openedAt));
  const openedAt = episodes[0]?.openedAt;
  const held = !episodes.length ? 'missing-episode-metadata' : openedTimes.size !== 1 ? 'ambiguous-episode-metadata'
    : !time(openedAt, now) || loggedSmellEventId(key, openedAt) !== entry.eventId ? 'invalid-episode-metadata' : null;
  if (held) return { key, entry, held };
  return { key: entry.eventId, entry: { ...entry, episodeKey: key, episodeId: entry.payload.detail.episode,
    openedAt, nextAttemptAt: 0, degradedLoggedAt: 0 } };
}

/** Validate saved data independently of folding; recover every active subject without inventing age evidence. */
export function validateLoggedSmellMemory(state, now) {
  const subjects = {}, sources = {}, outbox = {}, skipped = { invalidMemory: 0 }, warnings = [];
  for (const [subject, mem] of entries(state.loggedSmells)) {
    if (!plain(mem) || !parts(subject) || mem.source !== parts(subject)[0]
      || !time(mem.firstAt, now) || !time(mem.lastAt, now) || mem.firstAt > mem.lastAt
      || !Number.isSafeInteger(mem.sightings) || mem.sightings <= 0
      || !Array.isArray(mem.lastHashes) || !mem.lastHashes.every(h => typeof h === 'string' && /^[a-f0-9]{12}$/.test(h))
      || (!mem.lastHashes.length && mem.recovered !== true)
      || typeof mem.lastLine !== 'string' || mem.lastLine.length > 200
      || ('recovered' in mem && mem.recovered !== true)) { skipped.invalidMemory++; continue; }
    subjects[subject] = { ...mem, lastHashes: [...mem.lastHashes] };
  }
  for (const ep of Object.values(state.episodes ?? {})) {
    if (ep?.smell !== 'logged-smell-persisting' || !OPEN.has(ep.status) || subjects[ep.subject]) continue;
    const source = parts(ep.subject)?.[0];
    if (!source) throw new Error('logged-smells-invalid-active-subject');
    subjects[ep.subject] = { source, firstAt: Number.isSafeInteger(ep.openedAt) && ep.openedAt >= 0 ? Math.min(ep.openedAt, now) : now,
      lastAt: now, lastHashes: [], sightings: 1, lastLine: '', recovered: true };
  }
  for (const [source, value] of entries(state.loggedSmellSources)) {
    let end = -1;
    const valid = plain(value) && time(value.checkedAt, now) && Array.isArray(value.held) && value.held.length <= 64
      && value.held.every(pair => {
        if (!Array.isArray(pair) || pair.length !== 2 || !time(pair[0], now) || !time(pair[1], now) || pair[0] >= pair[1] || pair[0] < end) return false;
        end = pair[1]; return true;
      });
    if (!valid) { skipped.invalidMemory++; sources[source] = { checkedAt: now, held: [] }; }
    else sources[source] = { checkedAt: value.checkedAt, held: value.held.map(pair => [...pair]) };
  }
  for (const [savedKey, saved] of entries(state.loggedSmellOutbox)) {
    const { key, entry: e, held } = migrateLegacyReservation(savedKey, saved, state, now);
    if (held) {
      // Retain the recognized legacy reservation; the publisher refuses its old schema until metadata is restored.
      outbox[key] = { ...e, payload: { ...e.payload, detail: { ...e.payload.detail } } };
      warnings.push(`logged-smells: legacy-outbox-held ${key} ${held}; restore episode metadata before retry`);
      continue;
    }
    if (!validLoggedSmellReservation(key, e, now)) {
      skipped.invalidMemory++;
      warnings.push(`logged-smells: invalid outbox entry ${key}`);
      continue;
    }
    outbox[key] = { ...e, payload: { ...e.payload, detail: { ...e.payload.detail } },
      nextAttemptAt: e.nextAttemptAt > now + 3_600_000 ? now : e.nextAttemptAt,
      degradedLoggedAt: e.degradedLoggedAt > now ? 0 : e.degradedLoggedAt };
  }
  return { subjects, sources, outbox, skipped, warnings };
}

export function validLoggedSmellReservation(key, e, now) {
  if (!plain(e) || typeof key !== 'string' || !/^[a-f0-9]{16}$/.test(key) || e.eventId !== key
    || typeof e.episodeKey !== 'string' || !e.episodeKey.startsWith('logged-smell-persisting::')
    || !e.episodeKey.slice('logged-smell-persisting::'.length)
    || typeof e.episodeId !== 'string' || !e.episodeId.trim() || !time(e.openedAt, now)
    || loggedSmellEventId(e.episodeKey, e.openedAt) !== key
    || !['pending', 'published'].includes(e.status) || !nonnegative(e.attempts)
    || !nonnegative(e.nextAttemptAt) || !nonnegative(e.degradedLoggedAt)
    || !plain(e.payload) || e.payload.kind !== 'smell-persisting' || !plain(e.payload.detail)) return false;
  return e.payload.detail.eventId === key && e.payload.detail.episode === e.episodeId
    && e.payload.detail.subject === e.episodeKey.slice('logged-smell-persisting::'.length);
}

export function loggedSmellReservation(ep, mem) {
  const episodeKey = `logged-smell-persisting::${ep.subject}`, eventId = loggedSmellEventId(episodeKey, ep.openedAt);
  const [source, smellId] = parts(ep.subject);
  const ref = /(?:([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+))?#(\d+)$/.exec(ep.subject);
  return { eventId, episodeKey, episodeId: ep.id, openedAt: ep.openedAt, status: 'pending', attempts: 0, nextAttemptAt: 0, degradedLoggedAt: 0,
    payload: { kind: 'smell-persisting', repo: ref?.[1] ?? 'unknown', ...(ref ? { pr: Number(ref[2]) } : {}), daemon: 'health-watch',
      detail: { eventId, smell: smellId, source, subject: ep.subject, firstAt: mem.firstAt, lastAt: mem.lastAt, sightings: mem.sightings,
        ageMin: (mem.lastAt - mem.firstAt) / 60_000, owner: source, episode: ep.id, line: mem.lastLine } } };
}

/** Intervals are never consumed by a record: every gap receives only its own overlap. */
export function heldWithin(intervals, a, b) {
  return (intervals ?? []).reduce((sum, [from, to]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0);
}
const quiet = (mem, sources, now, cfg) => now - mem.lastAt - heldWithin(sources[mem.source]?.held, mem.lastAt, now) >= cfg.loggedSmellQuietMs;

export function foldLoggedSmells(prev = {}, sourceResults, nowMs, cfg) {
  if (!Number.isFinite(cfg.loggedSmellQuietMs) || cfg.loggedSmellQuietMs <= 0) throw new Error('logged-smells-invalid-quiet-config');
  const subjects = Object.fromEntries(Object.entries(prev ?? {}).map(([key, value]) => [key, { ...value, lastHashes: [...value.lastHashes] }]));
  const sources = Object.fromEntries(Object.entries(cfg.sources ?? {}).map(([key, value]) => [key, { ...value, held: value.held.map(pair => [...pair]) }]));
  const skipped = { malformed: 0, future: 0, stale: 0, capped: 0 };
  const names = new Set([...Object.keys(sources), ...Object.keys(sourceResults ?? {}), ...Object.values(subjects).map(m => m.source)]);
  for (const source of names) {
    const result = sourceResults?.[source], prior = sources[source];
    const entry = sources[source] = { checkedAt: nowMs, held: prior?.held ?? [] };
    if (result?.ok !== true && prior) {
      const from = Math.max(prior.checkedAt, nowMs - 1_200_000);
      if (from < nowMs) {
        const last = entry.held.at(-1);
        if (last && last[1] >= from) last[1] = Math.max(last[1], nowMs);
        else entry.held.push([from, nowMs]);
        entry.held = entry.held.slice(-64);
      }
    }
  }
  const availability = mem => {
    const result = sourceResults?.[mem.source];
    delete mem.held; delete mem.degraded;
    if (result?.ok !== true) mem.held = true;
    if ((result?.skipped?.malformed ?? 0) > 0) mem.degraded = true;
  };
  for (const value of Object.values(subjects)) availability(value);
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
      if (!mem || atMs - mem.lastAt - heldWithin(sources[source]?.held, mem.lastAt, atMs) >= cfg.loggedSmellQuietMs) {
        mem = subjects[subject] = { source, firstAt: atMs, lastAt: atMs, lastHashes: [], sightings: 0, lastLine: line };
      }
      mem.lastHashes = atMs === mem.lastAt ? [...mem.lastHashes, lineHash].sort() : [lineHash];
      mem.lastAt = atMs;
      mem.sightings++;
      mem.lastLine = line;
      availability(mem);
    }
  }
  for (const [subject, mem] of Object.entries(subjects)) {
    if (!mem.held && !mem.degraded && quiet(mem, sources, nowMs, cfg) && !active(cfg.episodes, subject)) delete subjects[subject];
  }
  for (const [source, entry] of Object.entries(sources)) {
    const remembered = Object.values(subjects).filter(mem => mem.source === source);
    if (remembered.length) {
      const earliest = Math.min(...remembered.map(mem => mem.lastAt));
      entry.held = entry.held.filter(([, end]) => end > earliest);
    } else if (sourceResults?.[source]?.ok === true) entry.held = [];
    if (!(source in (sourceResults ?? {})) && !remembered.length) delete sources[source];
  }
  return { subjects, sources, skipped };
}

export default {
  id: 'logged-smell-persisting', scope: 'host', cadence: 'every-tick', probes: ['loggedSmells'],
  openAfter: 1, closeAfter: 2, severity: 'medium', action: 'alert', notify: 'never',
  evaluate(_probes, { loggedSmells, now, config, episodes }) {
    if (!loggedSmells) return null;
    return Object.entries(loggedSmells.subjects).flatMap(([subject, mem]) => {
      const carried = mem.held || mem.degraded || (mem.recovered && !quiet(mem, loggedSmells.sources, now, config));
      if (carried && !active(episodes, subject)) return [];
      const age = mem.lastAt - mem.firstAt;
      return [{ subject, breach: !!carried || (age >= config.loggedSmellPersistMs && !quiet(mem, loggedSmells.sources, now, config)),
        ...(carried ? { carried: true } : {}),
        measure: { source: mem.source, firstAt: mem.firstAt, lastAt: mem.lastAt, sightings: mem.sightings, ageMin: age / 60_000, line: mem.lastLine },
        summary: `${subject} logged SMELL for ${Math.floor(age / 60_000)} min${carried ? ' (source unavailable, degraded or recovering; held)' : ''}`,
        recommendation: `owner: ${mem.source}; orchestrator runs the stuck-PR trace on the PR first` }];
    });
  },
};
