import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import smell, { parseLoggedSmells, foldLoggedSmells } from '../logged-smell-persisting.mjs';
import { DEFAULT_HEALTH_CONFIG, runHealthTick, episodeKey } from '../../health-watch-core.mjs';
import { validateSmellShape } from '../../health-smells-shape.mjs';

const t0 = Date.parse('2026-12-07T00:00:00Z');
const subject = 'drain:enqueue-not-entering:#7747';
const key = episodeKey(smell.id, subject);
const cfg = { loggedSmellPersistMs: 60, loggedSmellQuietMs: 40 };
const record = (atMs, lineHash = String(atMs), ref = '#7747') => ({
  atMs, lineHash: /^[a-f0-9]{12}$/.test(lineHash) ? lineHash : /^[a-f0-9]$/.test(lineHash) ? lineHash.repeat(12) : createHash('sha256').update(String(lineHash)).digest('hex').slice(0,12), source: 'drain', smellId: 'enqueue-not-entering', ref, line: 'SMELL enqueue-not-entering — #7747',
});
const sources = records => ({ drain: { ok: true, records, skipped: { malformed: 0, future: 0 } } });
const fold = (prev, records, now, extra = {}) => foldLoggedSmells(prev, sources(records), now, { ...cfg, ...extra });
const run = (state, records, now, config = cfg) => runHealthTick(state, { loggedSmells: { sources: sources(records) } }, [smell], now, { config });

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
    expect(first.subjects[subject]).toMatchObject({ firstAt: 0, lastAt: 30, sightings: 3, lastHashes: ['a'.repeat(12), 'b'.repeat(12)] });
    const next = fold(first.subjects, [record(29), record(30, 'a'), record(30, 'c')], 30);
    expect(next.skipped.stale).toBe(2);
    expect(next.subjects[subject]).toMatchObject({ sightings: 4, lastHashes: ['a'.repeat(12), 'b'.repeat(12), 'c'.repeat(12)] });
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
    const capped = fold(prev, [record(200, 'new', '#201'), record(201, 'new2', '#201')], 201, { episodes, sourceHistory: { drain: { checkedAt: 199, held: [] } } });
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


// Saved memory is untrusted. These fixtures never inspect the checkout or host.
describe('logged smells saved-memory contract', () => {
  const m = 60_000, now = 1000 * m;
  const S = (firstAt = 900*m, lastAt = 950*m) => ({ source: 'drain', firstAt, lastAt,
    lastHashes: ['aaaaaaaaaaaa'], sightings: 1, lastLine: 'x' });
  const R = (records = [], malformed = 0) => ({ ok: true, records, skipped: { malformed, future: 0 } });
  const U = { ok: false, reason: 'read-error' };
  const history = { checkedAt: 990*m, held: [] };
  const ep = status => ({ [key]: { status, openedAt: 800*m } });
  const F = (prev, result = R(), time = now, extra = {}) => foldLoggedSmells(prev, { drain: result }, time,
    { loggedSmellPersistMs: 360*m, loggedSmellQuietMs: 120*m, sourceHistory: { drain: history }, ...extra });

  it('heldWithin: clips to the asked range', async () => {
    const { heldWithin } = await import('../logged-smell-persisting.mjs');
    for (const [a,b,total] of [[0,50,20],[15,35,10],[12,18,6],[10,20,10],[20,30,0],[15,15,0],[50,10,0]])
      expect(heldWithin([[10,20],[30,40]], a, b)).toBe(total);
    expect(heldWithin([], 0, 50)).toBe(0);
  });
  it.each([null, [], 'x', 7, undefined])('invalid memory: subject container (%j)', prev => {
    const r = F(prev);
    expect(r.subjects).toEqual({});
    expect(r.skipped.invalidMemory).toBe(prev === undefined ? 0 : 1);
  });
  const badFields = [
    ['source','review'], ['source',undefined], ['firstAt',-1], ['firstAt',1.5], ['firstAt','900'],
    ['firstAt',null], ['firstAt',950*m+1], ['lastAt',NaN], ['lastAt','950'], ['lastAt',now+300001],
    ['sightings',0], ['sightings',-1], ['sightings',1.5], ['sightings','2'],
    ['lastHashes','aaaaaaaaaaaa'], ['lastHashes',[]], ['lastHashes',['AAAAAAAAAAAA']],
    ['lastHashes',['aaaaaaaaaaa']], ['lastHashes',[1]], ['lastLine','x'.repeat(201)], ['lastLine',null],
    ['recoveredAt',-1], ['recoveredAt',1.5], ['recoveredAt',null], ['recoveredAt',now+300001],
  ];
  it.each(badFields)('invalid memory: subject %s is dropped and counted (%j)', (field,value) => {
    const r = F({ [subject]: { ...S(), [field]: value } });
    expect(r.subjects).toEqual({}); expect(r.skipped.invalidMemory).toBe(1);
  });
  it.each(['drain:enqueue-not-entering', ':enqueue-not-entering:#7747', 'drain::#7747', 'drain:enqueue-not-entering:'])
    ('invalid memory: subject key %s is dropped and counted', badKey => {
      const r = F({ [badKey]: S() }); expect(r.subjects).toEqual({}); expect(r.skipped.invalidMemory).toBe(1);
    });
  it.each([null, [], 'x'])('invalid memory: subject entry %j is dropped and counted', entry => {
    const r = F({ [subject]: entry }); expect(r.subjects).toEqual({}); expect(r.skipped.invalidMemory).toBe(1);
  });
  it.each([{}, {firstAt:0}, {lastAt:now+300000}, {lastLine:'x'.repeat(200)},
    {lastHashes:[], recoveredAt:950*m}, {recoveredAt:now+300000}])('valid memory: subject limits (%j)', change => {
    const entry = { ...S(), ...change }, r = F({[subject]:entry});
    expect(r.subjects[subject]).toMatchObject(entry); expect(r.skipped.invalidMemory).toBe(0);
  });
  it.each(['open','flapping'])('invalid memory: active episode gets the recovery entry (%s)', status => {
    for (const openedAt of [800*m,1001*m,'x']) {
      const r = F({[subject]:{...S(),sightings:0}}, R(), now,
        { episodes: { [key]: { status, openedAt } } });
      expect(r.subjects[subject]).toMatchObject({source:'drain',firstAt:openedAt === 800*m ? openedAt : now,
        lastAt:now,lastHashes:[],sightings:1,lastLine:'',recoveredAt:now});
    }
  });
  const badHistory = [null,'x',[], {}, {checkedAt:-1,held:[]}, {checkedAt:1.5,held:[]},
    {checkedAt:'990',held:[]}, {checkedAt:now+300001,held:[]}, {checkedAt:990*m},
    ...[{},'x',[[900*m]],[[900*m,910*m,920*m]],[[910*m,900*m]],[[900*m,900*m]],
      [[-1,10]],[[1.5,10]],[['900',910*m]],[[900*m,now+300001]],
      [[920*m,930*m],[900*m,910*m]],[[900*m,910*m],[905*m,920*m]],
      Array.from({length:65},(_,i)=>[10*m*i,10*m*i+m])].map(held=>({checkedAt:990*m,held})),
  ];
  it.each(badHistory.map(entry=>({entry})))('invalid memory: source history is reset and recovers the subject (%#)', ({entry}) => {
    const r = F({[subject]:S(850*m,895*m)}, R(), now, {episodes:ep('open'),sourceHistory:{drain:entry}});
    expect(r.sources.drain).toEqual({checkedAt:now,held:[]}); expect(r.skipped.invalidMemory).toBe(1);
    expect(r.subjects[subject]).toMatchObject({...S(850*m,895*m),recoveredAt:now});
  });
  it.each([null,[], 'x', {}])('invalid memory: source container triggers recovery (%j)', sourceHistory => {
    const r = F({[subject]:S(850*m,895*m)}, R(), now, {episodes:ep('open'),sourceHistory});
    expect(r.sources.drain).toEqual({checkedAt:now,held:[]});
    expect(r.subjects[subject]).toMatchObject({...S(850*m,895*m),recoveredAt:now});
    expect(r.skipped.invalidMemory).toBe(sourceHistory && !Array.isArray(sourceHistory) && typeof sourceHistory === 'object' ? 0 : 1);
  });
  it.each([{checkedAt:990*m,held:[[900*m,910*m]]}, {checkedAt:now+300000,held:[]},
    {checkedAt:990*m,held:[[900*m,905*m],[905*m,910*m]]},
    {checkedAt:990*m,held:[[900*m,now+300000]]},
    {checkedAt:990*m,held:Array.from({length:64},(_,i)=>[900*m+1000*i,900*m+1000*i+500])}])
    ('valid memory: source history limits (%#)', entry => {
      const r=F({[subject]:S(850*m,895*m)},R(),now,{episodes:ep('open'),sourceHistory:{drain:entry}});
      expect(r.sources.drain.held).toEqual(entry.held); expect(r.skipped.invalidMemory).toBe(0);
      expect(r.subjects[subject]).not.toHaveProperty('recoveredAt');
    });
  it('source history: gap limit counts only readable time', () => {
    for (const [base,boundary] of [[0,180*m],[60*m,210*m]]) for(const delta of [-1,0]) {
      const r=F({[subject]:S(base,base)}, R([record(boundary+delta,'bbbbbbbbbbbb')]),boundary+delta,
        {sourceHistory:{drain:{checkedAt:90*m,held:[[30*m,90*m]]}}});
      expect(r.subjects[subject]).toMatchObject({firstAt:delta ? base : boundary,sightings:delta ? 2 : 1});
    }
  });
  it('source history: one interval discounts two subjects', () => {
    const prev={},records=[];
    for(const ref of ['#1','#2']) {prev[`drain:enqueue-not-entering:${ref}`]=S(0,0);records.push(record(179*m,'bbbbbbbbbbbb',ref));}
    const r=F(prev,R(records),179*m,{sourceHistory:{drain:{checkedAt:90*m,held:[[30*m,90*m]]}}});
    for(const mem of Object.values(r.subjects)) expect(mem).toMatchObject({firstAt:0,sightings:2});
  });
  it('source history: unreadable time is added and merged', () => {
    for(const [entry,time,held] of [[undefined,10,[]],[{checkedAt:10*m,held:[]},20,[[10*m,20*m]]],
      [{checkedAt:20*m,held:[[10*m,20*m]]},30,[[10*m,30*m]]],
      [{checkedAt:40*m,held:[[10*m,20*m]]},50,[[10*m,20*m],[40*m,50*m]]],
      [{checkedAt:60*m,held:[]},60,[]],[{checkedAt:62*m,held:[]},60,[]]]) {
      expect(F({},U,time*m,{sourceHistory:entry ? {drain:entry} : {}}).sources.drain).toEqual({checkedAt:time*m,held});
    }
    expect(F({},R(),20*m,{sourceHistory:{drain:{checkedAt:10*m,held:[[0,10*m]]}}}).sources.drain.held).toEqual([[0,10*m]]);
  });
  it('source history: one tick adds at most 20 minutes', () => {
    for(const checkedAt of [0,40*m-1,40*m,40*m+1])
      expect(F({},U,60*m,{sourceHistory:{drain:{checkedAt,held:[]}}}).sources.drain.held).toEqual([[Math.max(checkedAt,40*m),60*m]]);
  });
  it('source history: the 65th interval joins the two oldest', () => {
    for(const count of [63,64]) {
      const held=Array.from({length:count},(_,i)=>[100*i,100*i+50]);
      const r=F({[subject]:S(0,0)},U,6450,{sourceHistory:{drain:{checkedAt:6400,held}}});
      const expected=[...held,[6400,6450]]; if(count===64) expected.splice(0,2,[0,150]);
      expect(r.sources.drain.held).toEqual(expected);
    }
  });
  it('source history: pruning uses the source smallest lastAt after the fold', () => {
    const entry={checkedAt:100*m,held:[[10*m,60*m],[70*m,90*m]]};
    const r=F({[subject]:S(60*m,60*m)},R(),110*m,{sourceHistory:{drain:entry}});
    expect(r.sources.drain.held).toEqual([[70*m,90*m]]);
    expect(F({},R(),110*m,{sourceHistory:{drain:entry}}).sources.drain.held).toEqual(entry.held);
    expect(F({[subject]:S(60*m,60*m)},R([record(100*m,'bbbbbbbbbbbb')]),110*m,
      {sourceHistory:{drain:entry}}).sources.drain.held).toEqual([]);
  });
  it('recoveredAt: quiet base and run continuation', () => {
    for(const time of [220*m-1,220*m]) {
      const r=F({[subject]:{...S(0,60*m),recoveredAt:100*m}},R(),time,{episodes:ep('open'),sourceHistory:{drain:{checkedAt:90*m,held:[]}}});
      const evaluated=smell.evaluate({}, {loggedSmells:r,now:time,config:{loggedSmellPersistMs:360*m,loggedSmellQuietMs:120*m},episodes:ep('open')});
      expect(evaluated[0].breach).toBe(time<220*m);
      if(time<220*m) expect(evaluated[0].carried).toBe(true);
    }
    for(const time of [219*m,220*m]) {
      const r=F({[subject]:{...S(0,60*m),recoveredAt:100*m}},R([record(time,'bbbbbbbbbbbb')]),time,{episodes:ep('open'),sourceHistory:{drain:{checkedAt:90*m,held:[]}}});
      expect(r.subjects[subject].firstAt).toBe(time<220*m ? 0 : time);
      if(time<220*m) expect(r.subjects[subject].recoveredAt).toBe(100*m);
      else expect(r.subjects[subject]).not.toHaveProperty('recoveredAt');
    }
  });
  it('degraded: malformed line carries the active subject', () => {
    for(const malformed of [0,1]) {
      const r=F({[subject]:S(0,0)},R([],malformed),130*m,{episodes:ep('open'),sourceHistory:{drain:{checkedAt:120*m,held:[]}}});
      expect(r.sources.drain.held).toEqual([]);
      const evaluated=smell.evaluate({}, {loggedSmells:r,now:130*m,config:{loggedSmellPersistMs:360*m,loggedSmellQuietMs:120*m},episodes:ep('open')});
      expect(evaluated[0].breach).toBe(!!malformed);
      if(malformed) expect(evaluated[0].carried).toBe(true);
    }
  });
});

it('shape: notify never with severity high is rejected', () => {
  expect(()=>validateSmellShape({...smell,severity:'high'},'fixture.mjs')).toThrow(/notify/);
});
