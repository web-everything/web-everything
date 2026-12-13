import { describe, it, expect } from 'vitest';
import smell, { parseLoggedSmells, foldLoggedSmells } from '../logged-smell-persisting.mjs';
import { DEFAULT_HEALTH_CONFIG, runHealthTick, episodeKey } from '../../health-watch-core.mjs';
import { validateSmellShape } from '../../health-smells-shape.mjs';

const t0 = Date.parse('2026-12-07T00:00:00Z');
const subject = 'drain:enqueue-not-entering:#7747';
const key = episodeKey(smell.id, subject);
const cfg = { loggedSmellPersistMs: 60, loggedSmellQuietMs: 40 };
const record = (atMs, lineHash = String(atMs), ref = '#7747') => ({
  atMs, lineHash, source: 'drain', smellId: 'enqueue-not-entering', ref, line: 'SMELL enqueue-not-entering — #7747',
});
const sources = records => ({ drain: { ok: true, records, skipped: { malformed: 0, future: 0 } } });
const fold = (prev, records, now, extra = {}) => foldLoggedSmells(prev, sources(records), now, { ...cfg, ...extra });
const run = (state, records, now, config = cfg) => runHealthTick(state, { loggedSmells: { sources: sources(records) } }, [smell], now, { config });

describe('logged-smell-persisting', () => {
  it('a drain SMELL line repeating past loggedSmellPersistMs opens one episode for drain:enqueue-not-entering:#7747', () => {
    let state;
    for (const at of [0, 30, 60]) state = run(state, [record(t0 + at)], t0 + at).state;
    expect(state.episodes[key]).toMatchObject({ status: 'open', subject });
    expect(Object.keys(state.loggedSmellOutbox)).toEqual([key]);
    expect(run(state, [record(t0 + 70)], t0 + 70).transitions).toEqual([]);
  });

  it('parses all real shapes deterministically with an envelope, timezone offsets and missing timestamps', () => {
    const text = [
      '2026-12-07T00:00:00Z enqueue: SMELL enqueue-not-entering — #7747 repeated',
      '2026-12-07T01:00:00+01:00 ⚠ SMELL stale merge-gate: PR owner/name#12 stalled',
      'SMELL tick-starved — no tick',
      'ordinary log line',
    ].join('\n');
    const parsed = parseLoggedSmells(text, 'drain', t0);
    expect(parseLoggedSmells(text, 'drain', t0)).toEqual(parsed);
    expect(parsed.skipped).toEqual({ malformed: 0, future: 0 });
    expect(parsed.records.map(r => [r.atMs, r.smellId, r.ref])).toEqual([
      [t0, 'enqueue-not-entering', '#7747'], [t0, 'stale-merge-gate', 'owner/name#12'], [t0, 'tick-starved', '-'],
    ]);
  });

  it('counts malformed and future lines, accepting exactly five minutes of clock skew', () => {
    const parsed = parseLoggedSmells([
      '2026-99-07T00:00:00Z SMELL broken — x',
      '2026-12-07T00:00:00 SMELL broken — missing zone',
      '2026-12-07T00:00:00Z SMELL  — no id',
      '2026-12-07T00:05:00.001Z SMELL later — future',
      '2026-12-07T00:05:00Z SMELL boundary — allowed',
    ].join('\n'), 'drain', t0);
    expect(parsed.skipped).toEqual({ malformed: 3, future: 1 });
    expect(parsed.records).toHaveLength(1);
  });

  it('strips controls, caps evidence at 200 characters, hashes the complete stripped line', () => {
    const raw = `SMELL tick-starved — \u0000${'x'.repeat(240)}`;
    const a = parseLoggedSmells(raw, 'drain', t0).records[0];
    const b = parseLoggedSmells(raw.replace('\u0000', ''), 'drain', t0).records[0];
    const c = parseLoggedSmells(`${raw}y`, 'drain', t0).records[0];
    expect(a.line).toHaveLength(200);
    expect(a.line).not.toContain('\u0000');
    expect(a.lineHash).toMatch(/^[a-f0-9]{12}$/);
    expect(a.lineHash).toBe(b.lineHash);
    expect(a.lineHash).not.toBe(c.lineHash);
  });

  it('uses exact persistence, gap and quiet boundaries and configurable thresholds', () => {
    const a = run(undefined, [record(0), record(30), record(59)], 59);
    expect(a.state.episodes[key]).toBeUndefined();
    const b = run(a.state, [record(60)], 60);
    expect(b.state.episodes[key].status).toBe('open');
    const c = run(b.state, [], 100);
    expect(c.state.episodes[key].cleanStreak).toBe(1);
    const short = fold(undefined, [record(0), record(39)], 39);
    expect(short.subjects[subject]).toMatchObject({ firstAt: 0, sightings: 2 });
    const reset = fold(short.subjects, [record(79)], 79);
    expect(reset.subjects[subject]).toMatchObject({ firstAt: 79, sightings: 1 });
    expect(run(undefined, [record(0), record(9), record(10)], 10,
      { loggedSmellPersistMs: 10, loggedSmellQuietMs: 10 }).state.episodes[key].status).toBe('open');
    expect(DEFAULT_HEALTH_CONFIG.loggedSmellPersistMs).toBe(21_600_000);
    expect(DEFAULT_HEALTH_CONFIG.loggedSmellQuietMs).toBe(7_200_000);
  });

  it('sorts records, counts out-of-order/replay records, and remembers every same-timestamp hash', () => {
    const input = [record(30, 'b'), record(0, 'z'), record(30, 'a')];
    const first = fold(undefined, input, 30);
    expect(fold(undefined, input, 30)).toEqual(first);
    expect(first.subjects[subject]).toMatchObject({ firstAt: 0, lastAt: 30, sightings: 3, lastHashes: ['a', 'b'] });
    const next = fold(first.subjects, [record(29), record(30, 'a'), record(30, 'c')], 30);
    expect(next.skipped.stale).toBe(2);
    expect(next.subjects[subject]).toMatchObject({ sightings: 4, lastHashes: ['a', 'b', 'c'] });
    expect(first.subjects[subject].sightings).toBe(3);
  });

  it('drops quiet subjects only after close on a readable source', () => {
    const prev = fold(undefined, [record(0)], 0).subjects;
    expect(fold(prev, [], 40).subjects).toEqual({});
    const episodes = { [key]: { status: 'open' } };
    expect(fold(prev, [], 40, { episodes }).subjects[subject]).toBeDefined();
    const held = foldLoggedSmells(prev, { drain: { ok: false, reason: 'missing-dir' } }, 40, cfg);
    expect(held.subjects[subject]).toMatchObject({ firstAt: 0, lastAt: 0, held: true });
  });

  it('logged smells: cap saturation keeps open and flapping subjects', () => {
    const records = Array.from({ length: 200 }, (_, i) => record(i, String(i), `#${i}`));
    const prev = fold(undefined, records, 199, { loggedSmellQuietMs: 1000 }).subjects;
    const episodes = Object.fromEntries(Object.keys(prev).map((s, i) => [episodeKey(smell.id, s), { status: i % 2 ? 'open' : 'flapping' }]));
    const snapshot = structuredClone({ prev, episodes });
    const capped = fold(prev, [record(200, 'new', '#201'), record(201, 'new2', '#201')], 201, { episodes });
    expect(capped.skipped.capped).toBe(2);
    expect(capped.subjects).toEqual(prev);
    expect({ prev, episodes }).toEqual(snapshot);
    delete episodes[episodeKey(smell.id, 'drain:enqueue-not-entering:#0')];
    const evicted = fold(prev, [record(200, 'new', '#201')], 201, { episodes });
    expect(evicted.subjects['drain:enqueue-not-entering:#0']).toBeUndefined();
    expect(evicted.subjects['drain:enqueue-not-entering:#201']).toBeDefined();
  });

  it('validates the notify-never descriptor and rejects unsupported notify policies', () => {
    expect(validateSmellShape(smell, 'fixture.mjs')).toBe(smell);
    expect(smell).toMatchObject({ scope: 'host', cadence: 'every-tick', probes: ['loggedSmells'], openAfter: 1, closeAfter: 2, severity: 'medium', action: 'alert', notify: 'never' });
    expect(smell).not.toHaveProperty('escalateAfterMs');
    expect(() => validateSmellShape({ ...smell, notify: 'sometimes' }, 'fixture.mjs')).toThrow(/notify/);
  });
});

it('logged smells: rejects a bare SMELL marker and impossible calendar timestamp', () => {
  const parsed = parseLoggedSmells('SMELL\n2026-02-30T00:00:00Z SMELL tick-starved — impossible', 'drain', t0);
  expect(parsed.records).toEqual([]);
  expect(parsed.skipped.malformed).toBe(2);
});
