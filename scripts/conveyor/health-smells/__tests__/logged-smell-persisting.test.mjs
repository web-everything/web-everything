import { describe, it, expect } from 'vitest';
import smell, { parseLoggedSmells, foldLoggedSmells } from '../logged-smell-persisting.mjs';
import * as logged from '../logged-smell-persisting.mjs';
import { DEFAULT_HEALTH_CONFIG, runHealthTick, episodeKey } from '../../health-watch-core.mjs';
import { validateSmellShape } from '../../health-smells-shape.mjs';

const t0 = Date.parse('2026-12-07T00:00:00Z');
const subject = 'drain:enqueue-not-entering:#7747';
const key = episodeKey(smell.id, subject);
const cfg = { loggedSmellPersistMs: 60, loggedSmellQuietMs: 40 };
const hash = value => String(value).split('').map(c => c.charCodeAt(0).toString(16)).join('').padStart(12, '0').slice(-12);
const record = (atMs, lineHash = String(atMs), ref = '#7747') => ({
  atMs, lineHash: hash(lineHash), source: 'drain', smellId: 'enqueue-not-entering', ref, line: 'SMELL enqueue-not-entering — #7747',
});
const sources = records => ({ drain: { ok: true, records, skipped: { malformed: 0, future: 0 } } });
const fold = (prev, records, now, extra = {}) => foldLoggedSmells(prev, sources(records), now, { ...cfg, ...extra });
const run = (state, records, now, config = cfg) => runHealthTick(state, { loggedSmells: { sources: sources(records) } }, [smell], now, { config });

describe('logged-smell-persisting', () => {
  it('a drain SMELL line repeating past loggedSmellPersistMs opens one episode for drain:enqueue-not-entering:#7747', () => {
    let state;
    for (const at of [0, 30, 60]) state = run(state, [record(t0 + at)], t0 + at).state;
    expect(state.episodes[key]).toMatchObject({ status: 'open', subject });
    const entry = Object.values(state.loggedSmellOutbox)[0];
    expect(Object.keys(state.loggedSmellOutbox)).toEqual([entry.eventId]);
    expect(entry.episodeKey).toBe(key);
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
    expect(first.subjects[subject]).toMatchObject({ firstAt: 0, lastAt: 30, sightings: 3, lastHashes: [hash('a'), hash('b')] });
    const next = fold(first.subjects, [record(29), record(30, 'a'), record(30, 'c')], 30);
    expect(next.skipped.stale).toBe(2);
    expect(next.subjects[subject]).toMatchObject({ sightings: 4, lastHashes: [hash('a'), hash('b'), hash('c')] });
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

describe('logged smell memory validation and intervals', () => {
  const memory = () => ({ source: 'drain', firstAt: 0, lastAt: 10, sightings: 2, lastHashes: ['abcdef123456'], lastLine: 'fixture' });
  const validate = (state, now = 100) => logged.validateLoggedSmellMemory(state, now);
  it.each(['pending', 'published'])('logged smells: legacy outbox migration keeps %s identity, payload and attempts from an active episode', status => {
    const id = '1970-01-01-logged-smell-persisting-drain-enqueue-not-entering-7747-0000', eventId = 'e2c93d9a8821a458';
    const legacy = { eventId, status, attempts: 3, payload: { kind: 'smell-persisting',
      detail: { eventId, episode: id, subject, source: 'drain', line: 'original evidence' } } };
    const state = { episodes: { [key]: { key, id, smell: smell.id, subject, openedAt: 60, status: 'open' } }, loggedSmellOutbox: { [key]: legacy } };
    const snapshot = structuredClone(state);
    const result = validate(state);
    expect(result.outbox).toEqual({ [eventId]: { ...legacy, episodeKey: key, episodeId: id, openedAt: 60, nextAttemptAt: 0, degradedLoggedAt: 0 } });
    expect(result.skipped.invalidMemory).toBe(0);
    expect(result.warnings).toEqual([]);
    expect(state).toEqual(snapshot);
    expect(validate({ ...state, loggedSmellOutbox: result.outbox }).outbox).toEqual(result.outbox);
  });
  it('logged smells: skipped malformed lines mark a source degraded but valid records still fold', () => {
    const result = foldLoggedSmells({}, { drain: { ...sources([record(10)]).drain, skipped: { malformed: 1, future: 0 } } }, 10, cfg);
    expect(result.subjects[subject]).toMatchObject({ degraded: true, sightings: 1 });
    expect(result.skipped.malformed).toBe(1);
  });

  it.each([
    ['key', m => ['drain::#7747', m]], ['source', m => [subject, { ...m, source: 'other' }]],
    ['firstAt', m => [subject, { ...m, firstAt: -1 }]], ['firstAt after lastAt', m => [subject, { ...m, firstAt: 11 }]],
    ['lastAt', m => [subject, { ...m, lastAt: 300_101 }]], ['fractional time', m => [subject, { ...m, lastAt: 1.5 }]],
    ['sightings', m => [subject, { ...m, sightings: 0 }]], ['unsafe sightings', m => [subject, { ...m, sightings: 2 ** 53 }]],
    ['lastHashes', m => [subject, { ...m, lastHashes: ['ABCDEF123456'] }]],
    ['empty hashes', m => [subject, { ...m, lastHashes: [] }]], ['hash container', m => [subject, { ...m, lastHashes: null }]],
    ['lastLine', m => [subject, { ...m, lastLine: 'x'.repeat(201) }]], ['line type', m => [subject, { ...m, lastLine: null }]],
    ['recovered', m => [subject, { ...m, recovered: false }]], ['entry container', () => [subject, null]],
  ])('logged smells: invalid subject field %s is dropped and active subject recovered', (_field, corrupt) => {
    const [mapKey, value] = corrupt(memory());
    const result = validate({ loggedSmells: { [mapKey]: value }, episodes: { [key]: { smell: smell.id, subject, status: 'open', openedAt: 60 } } });
    expect(result.skipped.invalidMemory).toBe(1);
    expect(result.subjects).toEqual({ [subject]: { source: 'drain', firstAt: 60, lastAt: 100, sightings: 1, lastHashes: [], lastLine: '', recovered: true } });
  });

  it.each([null, [], 'bad'])('logged smells: corrupt subject container %j recovers active memory even over cap', container => {
    const episodes = Object.fromEntries(Array.from({ length: 201 }, (_, n) => {
      const s = `drain:tick-starved:#${n}`;
      return [`${smell.id}::${s}`, { smell: smell.id, subject: s, status: 'flapping', openedAt: 'bad' }];
    }));
    const result = validate({ loggedSmells: container, episodes });
    expect(Object.values(result.subjects)).toHaveLength(201);
    expect(Object.values(result.subjects).every(m => m.recovered && m.firstAt === 100)).toBe(true);
  });

  it.each([
    ['checkedAt', { checkedAt: -1, held: [] }], ['future checkedAt', { checkedAt: 300_101, held: [] }],
    ['held container', { checkedAt: 10, held: null }], ['oversize held', { checkedAt: 10, held: Array(65).fill([0, 1]) }],
    ['negative from', { checkedAt: 10, held: [[-1, 2]] }], ['empty interval', { checkedAt: 10, held: [[2, 2]] }],
    ['future to', { checkedAt: 10, held: [[0, 300_101]] }], ['fractional interval', { checkedAt: 10, held: [[0, 1.5]] }],
    ['overlap', { checkedAt: 10, held: [[0, 5], [4, 6]] }], ['unsorted', { checkedAt: 10, held: [[5, 6], [0, 4]] }],
    ['pair shape', { checkedAt: 10, held: [[0, 1, 2]] }], ['entry container', null],
  ])('logged smells: invalid source interval field %s uses no-discount default', (_field, value) => {
    const result = validate({ loggedSmellSources: { drain: value } });
    expect(result.sources.drain).toEqual({ checkedAt: 100, held: [] });
    expect(result.skipped.invalidMemory).toBe(1);
  });

  const intervals = (previous, now, result, subjects = { [subject]: memory() }, extra = {}) =>
    foldLoggedSmells(subjects, { drain: result }, now, { ...cfg, episodes: { [key]: { status: 'open' } }, sources: previous ? { drain: previous } : {}, ...extra });
  it('logged smells: merges touching outage intervals and caps a downtime tick at 20 minutes', () => {
    const a = intervals({ checkedAt: 10, held: [[0, 10]] }, 20, { ok: false });
    expect(a.sources.drain).toEqual({ checkedAt: 20, held: [[0, 20]] });
    const b = intervals(a.sources.drain, 2_000_000, { ok: false });
    expect(b.sources.drain.held).toEqual([[0, 20], [800_000, 2_000_000]]);
    expect(intervals(undefined, 20, { ok: false }).sources.drain.held).toEqual([]);
  });
  it('logged smells: clips outage discount to each record gap without consuming intervals', () => {
    const result = intervals({ checkedAt: 70, held: [[0, 20], [30, 60]] }, 70, sources([record(35), record(65)]).drain);
    expect(result.subjects[subject]).toMatchObject({ firstAt: 0, lastAt: 65, sightings: 4 });
    expect(result.sources.drain.held).toEqual([]);
  });
  it('logged smells: keeps at most 64 intervals, prunes old intervals and forgets absent unused sources', () => {
    const held = Array.from({ length: 64 }, (_, n) => [20 + n * 2, 21 + n * 2]);
    const result = intervals({ checkedAt: 150, held }, 151, { ok: false });
    expect(result.sources.drain.held).toHaveLength(64);
    expect(result.sources.drain.held[0]).toEqual(held[1]);
    const quiet = intervals(result.sources.drain, 200, sources([]).drain, {}, { episodes: {} });
    expect(quiet.sources.drain.held).toEqual([]);
    const absent = foldLoggedSmells({}, {}, 201, { ...cfg, sources: quiet.sources });
    expect(absent.sources).toEqual({});
  });
});
