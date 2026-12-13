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

export function foldLoggedSmells(prev = {}, sourceResults, nowMs, cfg) {
  if (!Number.isFinite(cfg.loggedSmellQuietMs) || cfg.loggedSmellQuietMs <= 0) throw new Error('logged-smells-invalid-quiet-config');
  const subjects = Object.fromEntries(Object.entries(prev ?? {}).map(([key, value]) => [key, { ...value, lastHashes: [...value.lastHashes] }]));
  const skipped = { malformed: 0, future: 0, stale: 0, capped: 0 };
  for (const value of Object.values(subjects)) {
    if (sourceResults?.[value.source]?.ok === true) delete value.held;
    else value.held = true;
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
      if (!mem || atMs - mem.lastAt >= cfg.loggedSmellQuietMs) {
        mem = subjects[subject] = { source, firstAt: atMs, lastAt: atMs, lastHashes: [], sightings: 0, lastLine: line };
      }
      mem.lastHashes = atMs === mem.lastAt ? [...mem.lastHashes, lineHash].sort() : [lineHash];
      mem.lastAt = atMs;
      mem.sightings++;
      mem.lastLine = line;
    }
  }
  for (const [subject, mem] of Object.entries(subjects)) {
    if (!mem.held && nowMs - mem.lastAt >= cfg.loggedSmellQuietMs && !active(cfg.episodes, subject)) delete subjects[subject];
  }
  return { subjects, skipped };
}

export default {
  id: 'logged-smell-persisting', scope: 'host', cadence: 'every-tick', probes: ['loggedSmells'],
  openAfter: 1, closeAfter: 2, severity: 'medium', action: 'alert', notify: 'never',
  evaluate(_probes, { loggedSmells, now, config, episodes }) {
    if (!Number.isFinite(config.loggedSmellPersistMs) || config.loggedSmellPersistMs <= 0) throw new Error('logged-smells-invalid-persist-config');
    return Object.entries(loggedSmells.subjects).flatMap(([subject, mem]) => {
      if (mem.held && !active(episodes, subject)) return [];
      const age = mem.lastAt - mem.firstAt;
      return [{ subject, breach: mem.held || (age >= config.loggedSmellPersistMs && now - mem.lastAt < config.loggedSmellQuietMs),
        ...(mem.held ? { carried: true } : {}),
        measure: { source: mem.source, firstAt: mem.firstAt, lastAt: mem.lastAt, sightings: mem.sightings, ageMin: age / 60_000, line: mem.lastLine },
        summary: `${subject} logged SMELL for ${Math.floor(age / 60_000)} min${mem.held ? ' (source unavailable; held)' : ''}`,
        recommendation: `owner: ${mem.source}; orchestrator runs the stuck-PR trace on the PR first` }];
    });
  },
};
