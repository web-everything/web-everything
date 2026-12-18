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
const safeTime = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const subjectParts = subject => {
  const last = subject.lastIndexOf(':'), second = subject.lastIndexOf(':', last - 1);
  return second > 0 && last > second + 1 && last < subject.length - 1
    ? [subject.slice(0, second), subject.slice(second + 1, last), subject.slice(last + 1)] : null;
};
export const LOGGED_SMELL_RETRY_BASE_MS = 600_000;
export const loggedSmellEventId = (key, openedAt) => createHash('sha256').update(`${key}|${openedAt}`).digest('hex').slice(0, 16);

/** Invalid saved entries cannot supply recovery evidence. Active episodes get conservative replacement memory. */
export function validateLoggedSmellMemory(prev, now, episodes = {}) {
  const subjects = {}, skipped = { invalidMemory: 0 };
  for (const [subject, mem] of Object.entries(plain(prev) ? prev : {})) {
    const parts = subjectParts(subject);
    if (!parts || !plain(mem) || mem.source !== parts[0]
      || !safeTime(mem.firstAt, now + 300_000) || !safeTime(mem.lastAt, now + 300_000) || mem.firstAt > mem.lastAt
      || !Number.isSafeInteger(mem.sightings) || mem.sightings <= 0
      || !Array.isArray(mem.lastHashes) || (!mem.lastHashes.length && mem.recovered !== true)
      || !mem.lastHashes.every(h => typeof h === 'string' && /^[a-f0-9]{12}$/.test(h))
      || typeof mem.lastLine !== 'string' || mem.lastLine.length > 200
      || ('recovered' in mem && mem.recovered !== true)) { skipped.invalidMemory++; continue; }
    subjects[subject] = { ...mem, lastHashes: [...mem.lastHashes] };
  }
  for (const ep of Object.values(episodes)) {
    if (ep.smell !== 'logged-smell-persisting' || !OPEN.has(ep.status) || subjects[ep.subject]) continue;
    const parts = typeof ep.subject === 'string' && subjectParts(ep.subject);
    if (!parts) throw new Error('logged-smells-invalid-active-subject');
    subjects[ep.subject] = { source: parts[0], firstAt: Number.isSafeInteger(ep.openedAt) ? Math.max(0, Math.min(ep.openedAt, now)) : now,
      lastAt: now, lastHashes: [], sightings: 1, lastLine: '', recovered: true };
  }
  return { subjects, skipped };
}

export function validateLoggedSmellSources(prev, now) {
  const sources = {}, skipped = { invalidMemory: 0 };
  for (const [source, mem] of Object.entries(plain(prev) ? prev : {})) {
    const valid = plain(mem) && safeTime(mem.checkedAt, now + 300_000) && Array.isArray(mem.held) && mem.held.length <= 64
      && mem.held.every((pair, i) => Array.isArray(pair) && pair.length === 2
        && safeTime(pair[0], now + 300_000) && safeTime(pair[1], now + 300_000) && pair[0] < pair[1]
        && (i === 0 || mem.held[i - 1][1] < pair[0]));
    sources[source] = valid ? { checkedAt: mem.checkedAt, held: mem.held.map(p => [...p]) } : { checkedAt: now, held: [] };
    if (!valid) skipped.invalidMemory++;
  }
  return { sources, skipped };
}

export function validateLoggedSmellOutbox(prev, now) {
  const outbox = {}, warnings = [], skipped = { invalidMemory: 0 };
  for (const [savedKey, saved] of Object.entries(plain(prev) ? prev : {})) {
    // The original outbox outlives episodes/history and did not save openedAt.
    // Keep its identity; lastAt is only a conservative age/scheduling timestamp.
    const legacy = savedKey.startsWith('logged-smell-persisting::') && plain(saved)
      && !['episodeKey', 'episodeId', 'openedAt', 'nextAttemptAt', 'degradedLoggedAt', 'legacyIdentity'].some(k => k in saved);
    const e = legacy ? { ...saved, episodeKey: savedKey, episodeId: saved.payload?.detail?.episode,
      openedAt: saved.payload?.detail?.lastAt, nextAttemptAt: 0, degradedLoggedAt: 0, legacyIdentity: true } : saved;
    const key = legacy ? e.eventId : savedKey;
    const subject = typeof e?.episodeKey === 'string' && e.episodeKey.startsWith('logged-smell-persisting::')
      ? e.episodeKey.slice('logged-smell-persisting::'.length) : '';
    if (!plain(e) || !/^[a-f0-9]{16}$/.test(key) || e.eventId !== key || !subject
      || !safeTime(e.openedAt, now + 300_000)
      || ('legacyIdentity' in e ? e.legacyIdentity !== true || e.openedAt !== e.payload?.detail?.lastAt
        : loggedSmellEventId(e.episodeKey, e.openedAt) !== key)
      || typeof e.episodeId !== 'string' || !e.episodeId.trim() || !['pending', 'published'].includes(e.status)
      || !Number.isSafeInteger(e.attempts) || e.attempts < 0 || !safeTime(e.nextAttemptAt, Number.MAX_SAFE_INTEGER)
      || !safeTime(e.degradedLoggedAt, Number.MAX_SAFE_INTEGER) || e.payload?.kind !== 'smell-persisting'
      || e.payload.detail?.eventId !== key || e.payload.detail?.episode !== e.episodeId || e.payload.detail?.subject !== subject) {
      skipped.invalidMemory++; warnings.push(`logged-smells: invalid outbox entry ${savedKey}`); continue;
    }
    if (Object.hasOwn(outbox, key)) throw new Error('logged-smells-duplicate-outbox-identity; repair health state');
    outbox[key] = { ...e, nextAttemptAt: e.nextAttemptAt > now + 3_600_000 ? now : e.nextAttemptAt,
      degradedLoggedAt: e.degradedLoggedAt > now ? 0 : e.degradedLoggedAt };
  }
  return { outbox, skipped, warnings };
}

/** Each record receives only the unreadable part of its own gap; intervals are never consumed by a record. */
export function heldWithin(intervals, from, to) {
  return intervals.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0);
}
const quiet = (mem, source, now, cfg) => now - mem.lastAt - heldWithin(source?.held ?? [], mem.lastAt, now) >= cfg.loggedSmellQuietMs;

export function foldLoggedSmells(prev = {}, sourceResults, nowMs, cfg) {
  if (!Number.isFinite(cfg.loggedSmellQuietMs) || cfg.loggedSmellQuietMs <= 0) throw new Error('logged-smells-invalid-quiet-config');
  const memory = validateLoggedSmellMemory(prev, nowMs, cfg.episodes);
  const savedSources = validateLoggedSmellSources(cfg.sources, nowMs);
  const subjects = memory.subjects, sources = savedSources.sources;
  const skipped = { malformed: 0, future: 0, stale: 0, capped: 0, invalidMemory: memory.skipped.invalidMemory + savedSources.skipped.invalidMemory };
  const names = new Set([...Object.keys(sourceResults ?? {}), ...Object.values(subjects).map(s => s.source)]);
  for (const source of [...names].sort()) {
    const result = sourceResults?.[source], prior = sources[source];
    const mem = sources[source] = prior ?? { checkedAt: nowMs, held: [] };
    if (result?.ok !== true && prior) {
      const from = Math.max(prior.checkedAt, nowMs - 1_200_000);
      if (from < nowMs) {
        const merged = [];
        for (const pair of [...mem.held, [from, nowMs]].sort((a, b) => a[0] - b[0])) {
          const last = merged.at(-1);
          if (last && pair[0] <= last[1]) last[1] = Math.max(last[1], pair[1]);
          else merged.push([...pair]);
        }
        mem.held = merged.slice(-64);
      }
    }
    mem.checkedAt = nowMs;
    if (result?.ok !== true) continue;
    if (!Array.isArray(result.records)) throw new Error(`logged-smells-malformed-source: ${source}`);
    skipped.malformed += result.skipped?.malformed ?? 0;
    skipped.future += result.skipped?.future ?? 0;
    for (const record of [...result.records].sort((a, b) => a.atMs - b.atMs || a.lineHash.localeCompare(b.lineHash))) {
      const { atMs, smellId, ref, lineHash, line } = record;
      const subject = `${source}:${smellId}:${ref}`;
      let value = subjects[subject];
      if (value && (atMs < value.lastAt || (atMs === value.lastAt && value.lastHashes.includes(lineHash)))) { skipped.stale++; continue; }
      if (!value && Object.keys(subjects).length >= 200) {
        const evict = Object.keys(subjects).filter(s => !active(cfg.episodes, s))
          .sort((a, b) => subjects[a].lastAt - subjects[b].lastAt || a.localeCompare(b))[0];
        if (!evict) { skipped.capped++; continue; }
        delete subjects[evict];
      }
      if (!value || atMs - value.lastAt - heldWithin(mem.held, value.lastAt, atMs) >= cfg.loggedSmellQuietMs) {
        value = subjects[subject] = { source, firstAt: atMs, lastAt: atMs, lastHashes: [], sightings: 0, lastLine: line };
      }
      value.lastHashes = atMs === value.lastAt ? [...value.lastHashes, lineHash].sort() : [lineHash];
      value.lastAt = atMs;
      value.sightings++;
      value.lastLine = line;
    }
  }
  for (const [subject, mem] of Object.entries(subjects)) {
    delete mem.held; delete mem.degraded;
    if (sourceResults?.[mem.source]?.ok !== true) mem.held = true;
    else if (sourceResults[mem.source].skipped?.malformed > 0) mem.degraded = true;
    if (!mem.held && !mem.degraded && quiet(mem, sources[mem.source], nowMs, cfg) && !active(cfg.episodes, subject)) delete subjects[subject];
  }
  for (const [source, mem] of Object.entries(sources)) {
    const remembered = Object.values(subjects).filter(s => s.source === source);
    if (!remembered.length && !Object.hasOwn(sourceResults ?? {}, source)) { delete sources[source]; continue; }
    if (remembered.length) {
      const oldest = Math.min(...remembered.map(s => s.lastAt));
      mem.held = mem.held.filter(([, end]) => end > oldest);
    } else if (sourceResults?.[source]?.ok === true) mem.held = [];
  }
  return { subjects, sources, skipped };
}

export default {
  id: 'logged-smell-persisting', scope: 'host', cadence: 'every-tick', probes: ['loggedSmells'],
  openAfter: 1, closeAfter: 2, severity: 'medium', action: 'alert', notify: 'never',
  evaluate(_probes, { loggedSmells, now, config, episodes }) {
    // An isolated fold failure supplies no recovery evidence to the episode machine.
    if (!loggedSmells) return null;
    return Object.entries(loggedSmells.subjects).flatMap(([subject, mem]) => {
      const held = mem.held || mem.degraded;
      if (held && !active(episodes, subject)) return [];
      const age = mem.lastAt - mem.firstAt;
      const carried = held || (mem.recovered && active(episodes, subject) && !quiet(mem, loggedSmells.sources[mem.source], now, config));
      return [{ subject, breach: !!carried || (age >= config.loggedSmellPersistMs && !quiet(mem, loggedSmells.sources[mem.source], now, config)),
        ...(carried ? { carried: true } : {}),
        measure: { source: mem.source, firstAt: mem.firstAt, lastAt: mem.lastAt, sightings: mem.sightings, ageMin: age / 60_000, line: mem.lastLine },
        summary: `${subject} logged SMELL for ${Math.floor(age / 60_000)} min${held ? ' (source unavailable or degraded; held)' : ''}`,
        recommendation: `owner: ${mem.source}; orchestrator runs the stuck-PR trace on the PR first` }];
    });
  },
};
