import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import * as logged from '../logged-smell-persisting.mjs';
import smell, { parseLoggedSmells, foldLoggedSmells } from '../logged-smell-persisting.mjs';
import { DEFAULT_HEALTH_CONFIG, runHealthTick, episodeKey } from '../../health-watch-core.mjs';
import { validateSmellShape } from '../../health-smells-shape.mjs';

const t0 = Date.parse('2026-12-07T00:00:00Z');
const subject = 'drain:enqueue-not-entering:#7747';
const key = episodeKey(smell.id, subject);
const cfg = { loggedSmellPersistMs: 60, loggedSmellQuietMs: 40 };
const hash = value => createHash('sha256').update(String(value)).digest('hex').slice(0, 12);
const record = (atMs, lineHash = String(atMs), ref = '#7747') => ({
  atMs, lineHash: hash(lineHash), source: 'drain', smellId: 'enqueue-not-entering', ref, line: 'SMELL enqueue-not-entering — #7747',
});
const sources = records => ({ drain: { ok: true, records, skipped: { malformed: 0, future: 0 } } });
const fold = (prev, records, now, extra = {}) => foldLoggedSmells(prev, sources(records), now, { ...cfg, ...extra });
const run = (state, records, now, config = cfg) => runHealthTick(state, { loggedSmells: { sources: sources(records) } }, [smell], now, { config });

describe('legacy logged-smell outbox validation', () => {
  const legacy = () => ({ eventId: 'a'.repeat(16), status: 'pending', attempts: 2,
    payload: { kind: 'smell-persisting', detail: { eventId: 'a'.repeat(16), episode: 'closed-episode', subject, lastAt: 60 } } });
  it.each([
    ['eventId', e => { e.eventId = 'bad'; }],
    ['payload identity', e => { e.payload.detail.eventId = 'b'.repeat(16); }],
    ['subject', e => { e.payload.detail.subject = 'other'; }],
    ['episode', e => { delete e.payload.detail.episode; }],
    ['timestamp', e => { delete e.payload.detail.lastAt; }],
    ['attempts', e => { e.attempts = -1; }],
    ['partial modern metadata', e => { e.openedAt = 60; }],
  ])('rejects invalid legacy %s without supplying recovery evidence', (_field, mutate) => {
    const entry = legacy(); mutate(entry);
    const result = logged.validateLoggedSmellOutbox({ [key]: entry }, 100);
    expect(result.outbox).toEqual({});
    expect(result.skipped.invalidMemory).toBe(1);
    expect(result.warnings).toEqual([`logged-smells: invalid outbox entry ${key}`]);
  });
  it('refuses duplicate legacy and migrated event identities rather than overwriting pending work', () => {
    const entry = legacy();
    const migrated = logged.validateLoggedSmellOutbox({ [key]: entry }, 100).outbox;
    expect(() => logged.validateLoggedSmellOutbox({ [key]: entry, ...migrated }, 100))
      .toThrow('logged-smells-duplicate-outbox-identity; repair health state');
  });
});

describe('logged-smell-persisting', () => {
  it('a drain SMELL line repeating past loggedSmellPersistMs opens one episode for drain:enqueue-not-entering:#7747', () => {
    let state;
    for (const at of [0, 30, 60]) state = run(state, [record(t0 + at)], t0 + at).state;
    expect(state.episodes[key]).toMatchObject({ status: 'open', subject });
    expect(Object.keys(state.loggedSmellOutbox)).toEqual([Object.values(state.loggedSmellOutbox)[0].eventId]);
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
    expect(first.subjects[subject]).toMatchObject({ firstAt: 0, lastAt: 30, sightings: 3, lastHashes: [hash('a'), hash('b')].sort() });
    const next = fold(first.subjects, [record(29), record(30, 'a'), record(30, 'c')], 30);
    expect(next.skipped.stale).toBe(2);
    expect(next.subjects[subject]).toMatchObject({ sightings: 4, lastHashes: [hash('a'), hash('b'), hash('c')].sort() });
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


describe('logged smells: validated memory and readable time', () => {
  const valid = () => ({ source: 'drain', firstAt: 0, lastAt: 60, sightings: 3, lastHashes: [hash('x')], lastLine: 'fixture' });
  const episodes = { [key]: { smell: smell.id, subject, status: 'open', openedAt: 60 } };
  it('degraded flag on skipped.malformed > 0 still folds valid records', () => {
    const result = foldLoggedSmells({ [subject]: valid() }, { drain: { ok: true, records: [record(70)], skipped: { malformed: 1 } } }, 70, { ...cfg, episodes });
    expect(result.subjects[subject]).toMatchObject({ degraded: true, lastAt: 70, sightings: 4 });
    expect(result.skipped.malformed).toBe(1);
  });
  it.each([
    ['source', 'other'], ['firstAt', -1], ['firstAt', 61], ['firstAt', 1.5], ['lastAt', 300_101],
    ['lastAt', NaN], ['sightings', 0], ['sightings', 1.5], ['lastHashes', []],
    ['lastHashes', ['X'.repeat(12)]], ['lastHashes', ['a'.repeat(12) + '\n']], ['lastHashes', null], ['lastLine', 'x'.repeat(201)], ['lastLine', null], ['recovered', false],
  ])('invalid subject field %s = %j recovers the active subject', (field, value) => {
    const result = logged.validateLoggedSmellMemory({ [subject]: { ...valid(), [field]: value } }, 100, episodes);
    expect(result.skipped.invalidMemory).toBe(1);
    expect(result.subjects[subject]).toEqual({ source: 'drain', firstAt: 60, lastAt: 100, sightings: 1, lastHashes: [], lastLine: '', recovered: true });
  });
  it.each(['bad', ':smell:ref', 'drain::ref', 'drain:smell:'])('invalid subject key %s is dropped', bad => {
    const result = logged.validateLoggedSmellMemory({ [bad]: valid() }, 100, {});
    expect(result.subjects).toEqual({});
    expect(result.skipped.invalidMemory).toBe(1);
  });
  it.each([null, [], 'bad'])('invalid memory container %j recovers even at the cap', container => {
    const result = logged.validateLoggedSmellMemory(container, 100, episodes);
    expect(result.subjects[subject].recovered).toBe(true);
    const memory = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`drain:s:#${i}`, valid()]));
    expect(Object.keys(logged.validateLoggedSmellMemory(memory, 100, episodes).subjects)).toHaveLength(201);
  });
  it.each([
    { checkedAt: -1, held: [] }, { checkedAt: 300_101, held: [] }, { checkedAt: 1.5, held: [] },
    { checkedAt: 100, held: null }, { checkedAt: 100, held: [[1, 1]] }, { checkedAt: 100, held: [[-1, 2]] },
    { checkedAt: 100, held: [[0, 300_101]] }, { checkedAt: 100, held: [[0, 1.5]] },
    { checkedAt: 100, held: [[3, 4], [1, 2]] }, { checkedAt: 100, held: [[0, 4], [3, 6]] },
    { checkedAt: 100, held: Array.from({ length: 65 }, (_, i) => [i * 2, i * 2 + 1]) },
  ])('invalid source interval memory %j gives no discount', memory => {
    const result = logged.validateLoggedSmellSources({ drain: memory }, 100);
    expect(result.sources.drain).toEqual({ checkedAt: 100, held: [] });
    expect(result.skipped.invalidMemory).toBe(1);
  });
  it('intervals merge, clip each record gap, and bound a down watcher to twenty minutes', () => {
    const result = foldLoggedSmells({ [subject]: valid() }, { drain: { ok: false } }, 2_000_100,
      { ...cfg, episodes, sources: { drain: { checkedAt: 100, held: [[50, 800_100]] } } });
    expect(result.sources.drain.held).toEqual([[50, 2_000_100]]);
    expect(logged.heldWithin(result.sources.drain.held, 1_000_000, 1_000_010)).toBe(10);
    const limited = foldLoggedSmells({ [subject]: valid() }, { drain: { ok: false } }, 4_000_000,
      { ...cfg, episodes, sources: { drain: { checkedAt: 100, held: [] } } });
    expect(limited.sources.drain.held).toEqual([[2_800_000, 4_000_000]]);
  });
  it('intervals retain at most 64, prune before lastAt, and remove absent unremembered sources', () => {
    const held = Array.from({ length: 64 }, (_, i) => [100 + i * 2, 101 + i * 2]);
    const result = foldLoggedSmells({ [subject]: valid() }, { drain: { ok: false } }, 300,
      { ...cfg, episodes, sources: { drain: { checkedAt: 290, held }, gone: { checkedAt: 0, held: [] } } });
    expect(result.sources.drain.held).toHaveLength(64);
    expect(result.sources.drain.held[0]).toEqual(held[1]);
    expect(result.sources.gone).toBeUndefined();
    const next = foldLoggedSmells(result.subjects, sources([record(310)]), 310, { ...cfg, episodes, sources: result.sources });
    expect(next.sources.drain.held).toEqual([]);
    expect(foldLoggedSmells({}, sources([]), 400, { ...cfg, sources: result.sources }).sources.drain.held).toEqual([]);
  });
});
