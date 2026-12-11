/** In-memory IO fixtures only: no host, checkout, credentials, subprocesses or live clock. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/gh-throttle.mjs', () => ({
  execFileSyncThrottled: () => { throw new Error('uninjected transport'); },
}));
vi.mock('../../lib/human-surface-net-diff.mjs', () => ({
  readHumanSurfaceNetFiles: () => { throw new Error('unexpected net diff'); },
}));
vi.mock('../../lib/marker-authorship.mjs', () => ({
  OPERATOR_LOGINS: ['fixture-operator'], isTrustedMarkerAuthor: () => false,
}));
vi.mock('../auto-round-grant.mjs', () => ({
  isCardOnlyNetDiff: () => { throw new Error('unexpected card check'); },
}));
vi.mock('../pr-comments-complete.mjs', () => ({
  readCompletePrCommentEditHistory: () => { throw new Error('unexpected comment read'); },
}));
import { readHeadAtPost, readForcePushes } from '../standing-ruling-io.mjs';

const REPO = 'web-everything/web-everything';
const H0 = '0'.repeat(40), H1 = '1'.repeat(40), H2 = '2'.repeat(40), H3 = '3'.repeat(40);
const REF = 'refs/heads/lane/fixture';
const C = '2026-12-05T12:00:00Z';
const NOW = Date.parse('2026-12-05T12:10:00Z');
const stamp = seconds => new Date(Date.parse(C) + seconds * 1000).toISOString();
const entry = (over = {}) => ({ ref: REF, timestamp: stamp(-60), before: H0, after: H1,
  activity_type: 'branch_creation', ...over });
const history = () => [
  entry({ timestamp: stamp(120), before: H2, after: H3, activity_type: 'push' }),
  entry({ timestamp: stamp(60), before: H1, after: H2, activity_type: 'push' }),
  entry(),
];
function fixture({ input = {}, meta = {}, pages = [history()], ports = {} } = {}) {
  const calls = [];
  const io = {
    gh: vi.fn(() => { throw new Error('unexpected gh'); }),
    readPrMeta: vi.fn(() => { calls.push('meta'); return {
      isCrossRepository: false, headRefName: 'lane/fixture', headRefOid: H3, ...meta,
    }; }),
    readActivity: vi.fn(({ page }) => { calls.push(`activity:${page}`); return pages[page - 1]; }),
    belongs: vi.fn(() => { calls.push('belongs'); return true; }),
    now: () => NOW, log: vi.fn(), ...ports,
  };
  const args = { repo: REPO, pr: { number: 17, headRefOid: H3 }, createdAt: C, ...input };
  return { args, io, calls, run: () => readHeadAtPost(args, io) };
}
function refused(result) {
  expect(result).toMatchObject({ ok: false, why: expect.any(String) });
  expect(result.why.length).toBeGreaterThan(0);
  expect(result).not.toHaveProperty('head');
}
const fullPage = page => Array.from({ length: 100 }, (_, i) => entry({
  timestamp: stamp(500 - (page - 1) * 100 - i), before: H3, after: H3, activity_type: 'push',
}));

describe('readHeadAtPost', () => {
  it('head at C equals r.head after two later pushes: counts', () => {
    const f = fixture();
    expect(f.run()).toEqual({ ok: true, head: H1 });
    expect(f.io.belongs).toHaveBeenCalledWith({ repo: REPO, number: 17, head: H1 }, { gh: f.io.gh });
    expect(f.calls).toEqual(['meta', 'activity:1', 'belongs']);
  });
  it('record posted after a push to H2 citing H1: 0', () => {
    const f = fixture({ input: { createdAt: stamp(90) } });
    expect(f.run()).toEqual({ ok: true, head: H2 });
    expect(f.run().head).not.toBe(H1);
  });
  it('force-push between C and now keeps the head at C', () => {
    const rows = history(); rows[1].activity_type = 'force_push';
    expect(fixture({ pages: [rows] }).run()).toEqual({ ok: true, head: H1 });
  });
  it.each(['tie at C: 0', 'entry with timestamp equal to C, to the second: unreadable'])('%s', () => {
    const rows = history(); rows[1].timestamp = stamp(0);
    const f = fixture({ input: { createdAt: stamp(0.9) }, pages: [rows] });
    refused(f.run()); expect(f.io.belongs).not.toHaveBeenCalled();
  });
  it('each activity entry logs its age', () => {
    const f = fixture();
    expect(f.run().ok).toBe(true);
    expect(f.io.log.mock.calls.map(([line]) => line)).toEqual(history().map(row =>
      `activity-age pr=17 after=${row.after} ageSec=${(NOW - Date.parse(row.timestamp)) / 1000}`));
  });
  it('a logging failure changes no result', () => {
    expect(fixture({ ports: { log: () => { throw new Error('log unavailable'); } } }).run())
      .toEqual({ ok: true, head: H1 });
  });
  it('malformed activity cannot inject control characters into diagnostics', () => {
    const rows = history(); rows[0].after = `${H3}\n\u001b[31mforged`;
    const f = fixture({ pages: [rows] }); refused(f.run());
    expect(f.io.log.mock.calls.flat().join('')).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
    expect(f.io.belongs).not.toHaveBeenCalled();
  });
  it('oversized activity names operator inspection as the fallback', () => {
    const f = fixture({ pages: [[...fullPage(1), entry()]] });
    const result = f.run(); refused(result); expect(result.why).toMatch(/operator.*inspection/);
    expect(f.io.belongs).not.toHaveBeenCalled();
  });
  it.each([
    ['cross-repository PR: unreadable', { isCrossRepository: true }],
    ['isCrossRepository true: unreadable', { isCrossRepository: true }],
    ['isCrossRepository missing: unreadable', { isCrossRepository: undefined }],
    ['missing headRefName: unreadable', { headRefName: undefined }],
    ['blank headRefName: unreadable', { headRefName: '   ' }],
    ['headRefName lane/x&ref=refs/heads/other: unreadable, 0 activity calls', { headRefName: 'lane/x&ref=refs/heads/other' }],
    ['headRefName over 255 characters: unreadable', { headRefName: 'x'.repeat(256) }],
    ['headRefName trailing newline: unreadable', { headRefName: 'lane/x\n' }],
    ['readPrMeta headRefOid missing: unreadable', { headRefOid: undefined }],
    ['readPrMeta headRefOid not 40-hex: unreadable', { headRefOid: 'xyz' }],
    ['readPrMeta headRefOid trailing newline: unreadable', { headRefOid: `${H3}\n` }],
    ['caller headRefOid differs from readPrMeta headRefOid: unreadable', { headRefOid: H2 }],
  ])('%s', (_name, meta) => {
    const f = fixture({ meta }); refused(f.run());
    expect(f.calls).toEqual(['meta']); expect(f.io.readActivity).not.toHaveBeenCalled();
    expect(f.io.belongs).not.toHaveBeenCalled();
  });
  it('readPrMeta throws: unreadable with no later calls', () => {
    const f = fixture({ ports: { readPrMeta: () => { throw new Error('metadata timed out'); } } });
    refused(f.run()); expect(f.io.readActivity).not.toHaveBeenCalled(); expect(f.io.belongs).not.toHaveBeenCalled();
  });
  it.each(['invalid', '2026-12-05T12:00:00', '2026-12-05T12:00:00+00:00', `${C}\n`, null])('invalid createdAt %s: unreadable', createdAt => {
    const f = fixture({ input: { createdAt } }); refused(f.run()); expect(f.calls).toEqual([]);
  });
  it.each(['activity request throws: unreadable', 'activity read error (403): ok:false with a why'])('%s', name => {
    const f = fixture({ ports: { readActivity: () => { throw new Error(name); } } });
    refused(f.run()); expect(f.io.belongs).not.toHaveBeenCalled();
  });
  it.each([
    ['activity page not an array: unreadable', {}],
    ['activity page missing: unreadable', undefined],
    ['activity page over 100: unreadable', [...fullPage(1), entry()]],
    ['non-object entry: unreadable', [null]],
    ['string entry: unreadable', ['entry']],
    ['array entry: unreadable', [[]]],
  ])('%s', (_name, page) => {
    const f = fixture({ pages: [page] }); refused(f.run());
    expect(f.calls).toEqual(['meta', 'activity:1']); expect(f.io.belongs).not.toHaveBeenCalled();
  });
  it.each([
    ['entry without a parseable timestamp: unreadable', { timestamp: 'bad' }],
    ['entry without a timestamp: unreadable', { timestamp: undefined }],
    ['entry with a before that is not 40-hex: unreadable', { before: 'bad' }],
    ['entry with an after that is not 40-hex: unreadable', { after: 'bad' }],
    ['all-zero before on push (not branch_creation): unreadable', { before: H0, activity_type: 'push' }],
    ['activity_type not in the allowlist (branch_rename): unreadable', { activity_type: 'branch_rename' }],
    ['branch_deletion between C and now: unreadable', { activity_type: 'branch_deletion', timestamp: stamp(30) }],
    ['entry ref differs: unreadable', { ref: 'refs/heads/other' }],
    ['entry ref missing: unreadable', { ref: undefined }],
    ['broken chain (before != next older after): unreadable', { after: H2 }],
  ])('%s', (_name, change) => {
    const rows = history(); Object.assign(rows[2], change);
    const f = fixture({ pages: [rows] }); refused(f.run()); expect(f.io.belongs).not.toHaveBeenCalled();
  });
  it('all-zero before on branch_creation: allowed', () => {
    expect(fixture().run()).toEqual({ ok: true, head: H1 });
  });
  it.each(['push', 'force_push', 'branch_creation', 'pr_merge', 'merge_queue_merge'])('allowed activity_type %s is accepted', activity_type => {
    const rows = history(); Object.assign(rows[2], { activity_type, before: H2 });
    expect(fixture({ pages: [rows] }).run()).toEqual({ ok: true, head: H1 });
  });
  it('branch_deletion before C: not this cause', () => {
    const rows = [...history(), entry({ timestamp: stamp(-120), activity_type: 'branch_deletion', after: H0 })];
    expect(fixture({ pages: [rows] }).run()).toEqual({ ok: true, head: H1 });
  });
  it('newest after != live headRefOid (late entry): unreadable', () => {
    const f = fixture({ pages: [history().slice(1)] });
    refused(f.run()); expect(f.io.belongs).not.toHaveBeenCalled();
  });
  it('activity out of newest-first order: unreadable', () => {
    const rows = history(); rows[1].timestamp = stamp(180);
    const f = fixture({ pages: [rows] }); refused(f.run()); expect(f.io.belongs).not.toHaveBeenCalled();
  });
  it.each([false, undefined, null, 1])('head at C not in the PR (belongs %s): unreadable', value => {
    const f = fixture({ ports: { belongs: vi.fn(() => value) } }); refused(f.run());
    expect(f.io.belongs).toHaveBeenCalledTimes(1);
  });
  it('belongs throws: unreadable with no later calls', () => {
    const f = fixture({ ports: { belongs: vi.fn(() => { throw new Error('membership timeout'); }) } });
    refused(f.run()); expect(f.io.belongs).toHaveBeenCalledTimes(1); expect(f.io.readActivity).toHaveBeenCalledTimes(1);
  });
  it('no entry with timestamp < C within 3 pages: unreadable (no fourth page)', () => {
    const f = fixture({ pages: [fullPage(1), fullPage(2), fullPage(3)] });
    const result = f.run(); refused(result); expect(result.why).toMatch(/cap|3 pages/);
    expect(f.calls).toEqual(['meta', 'activity:1', 'activity:2', 'activity:3']);
    expect(f.io.belongs).not.toHaveBeenCalled();
  });
  it('short activity history without an entry before C: unreadable, no later calls', () => {
    const f = fixture({ pages: [history().slice(0, 2)] }); refused(f.run());
    expect(f.calls).toEqual(['meta', 'activity:1']);
  });
  it('readHeadAtPost makes 1 meta + <=3 activity + 1 belongs calls', () => {
    const last = entry({ before: H2, after: H3, activity_type: 'push' });
    const f = fixture({ pages: [fullPage(1), fullPage(2), [last]] });
    expect(f.run()).toEqual({ ok: true, head: H3 });
    expect(f.calls).toEqual(['meta', 'activity:1', 'activity:2', 'activity:3', 'belongs']);
  });
  it('head found on a full activity page 3 returns without page 4', () => {
    const last = fullPage(3); last[99].timestamp = stamp(-60);
    const f = fixture({ pages: [fullPage(1), fullPage(2), last] });
    expect(f.run()).toEqual({ ok: true, head: H3 });
    expect(f.io.readActivity).toHaveBeenCalledTimes(3);
  });
  it('a later activity page throws: unreadable, no belongs or retry', () => {
    const readActivity = vi.fn(({ page }) => {
      if (page === 1) return fullPage(1);
      throw new Error('page 2 timeout');
    });
    const f = fixture({ ports: { readActivity } }); refused(f.run());
    expect(readActivity).toHaveBeenCalledTimes(2); expect(f.io.belongs).not.toHaveBeenCalled();
  });
  it('chain is checked across activity pages', () => {
    const f = fixture({ pages: [fullPage(1), [entry()]] }); refused(f.run());
    expect(f.io.belongs).not.toHaveBeenCalled(); expect(f.io.readActivity).toHaveBeenCalledTimes(2);
  });
  it.each(['other/repository', 'we', '', undefined])('non-WE repo %s makes 0 calls', repo => {
    const f = fixture({ input: { repo } }); refused(f.run()); expect(f.calls).toEqual([]);
    expect(f.io.gh).not.toHaveBeenCalled();
  });
  it('top-level caller headRefOid differs: unreadable', () => {
    const f = fixture({ input: { headRefOid: H2 } }); refused(f.run()); expect(f.calls).toEqual(['meta']);
  });
});

describe('default head readers with injected gh', () => {
  function defaultFixture({ headRefName = 'lane/fixture', activity = JSON.stringify(history()), failActivity } = {}) {
    const gh = vi.fn(args => {
      if (args[0] === 'pr') return JSON.stringify({ isCrossRepository: false, headRefName, headRefOid: H3 });
      if (args.some(arg => arg.includes('/activity?'))) {
        if (failActivity) throw new Error('HTTP 403 forbidden');
        return activity;
      }
      if (args.includes(`repos/${REPO}/commits/${H1}/pulls`)) return '17\n';
      throw new Error(`unexpected request: ${JSON.stringify(args)}`);
    });
    return { gh, run: () => readHeadAtPost({ repo: REPO, pr: 17, createdAt: C }, { gh, now: () => NOW, log: vi.fn() }) };
  }
  it('readPrMeta default asks gh pr view with --repo and the three fields', () => {
    const f = defaultFixture(); expect(f.run()).toEqual({ ok: true, head: H1 });
    expect(f.gh.mock.calls[0][0]).toEqual(['pr', 'view', '17', `--repo=${REPO}`, '--json', 'isCrossRepository,headRefName,headRefOid']);
    expect(f.gh.mock.calls[2][0]).toEqual(['api', '--paginate', `repos/${REPO}/commits/${H1}/pulls`, '--jq', '.[].number']);
  });
  it('readActivity default builds the activity path from the repo argument and per_page=100', () => {
    const f = defaultFixture(); expect(f.run().ok).toBe(true);
    expect(f.gh.mock.calls[1][0]).toEqual(['api', `repos/${REPO}/activity?ref=${encodeURIComponent(REF)}&per_page=100&page=1`]);
  });
  it('reserved characters preserve exactly one ref parameter', () => {
    const headRefName = 'lane/a.b_c-d/next';
    const f = defaultFixture({ headRefName, activity: JSON.stringify(history().map(row => ({ ...row, ref: `refs/heads/${headRefName}` }))) });
    expect(f.run().ok).toBe(true);
    const path = f.gh.mock.calls[1][0][1];
    expect(path).toContain(encodeURIComponent(`refs/heads/${headRefName}`));
    expect(new URLSearchParams(path.split('?')[1]).getAll('ref')).toEqual([`refs/heads/${headRefName}`]);
  });
  it.each([
    ['non-200 response: unreadable', { failActivity: true }],
    ['non-JSON response: unreadable', { activity: '<html>bad gateway</html>' }],
  ])('%s', (_name, options) => {
    const f = defaultFixture(options); refused(f.run()); expect(f.gh).toHaveBeenCalledTimes(2);
  });
});

describe('readForcePushes', () => {
  const event = (over = {}) => ({ event: 'head_ref_force_pushed', created_at: stamp(30), ...over });
  function timeline(pages) {
    const gh = vi.fn(args => {
      const page = Number(new URLSearchParams(args[1].split('?')[1]).get('page'));
      return JSON.stringify(pages[page - 1]);
    });
    return { gh, run: () => readForcePushes({ repo: REPO, number: 17 }, { gh }) };
  }
  it('returns every head_ref_force_pushed created_at', () => {
    const f = timeline([[event(), event({ event: 'commented' }), event({ created_at: stamp(90) })]]);
    expect(f.run()).toEqual([stamp(30), stamp(90)]);
  });
  it.each([
    ['committed', { event: 'committed', author: { date: stamp(-60) }, committer: { date: stamp(-60) } }],
    ['reviewed', { event: 'reviewed', submitted_at: stamp(-30) }],
    ['line-commented', { event: 'line-commented', comments: [{ created_at: stamp(-30) }] }],
    ['commit-commented', { event: 'commit-commented', comments: [{ created_at: stamp(-30) }] }],
    ['commented', { event: 'commented' }],
  ])('accepts a %s timeline event without top-level created_at', (_name, unrelated) => {
    const f = timeline([[unrelated, event({ created_at: stamp(60) })]]);
    expect(f.run()).toEqual([stamp(60)]);
    expect(f.gh).toHaveBeenCalledTimes(1);
  });
  it('never uses submitted_at as a substitute for force-push created_at', () => {
    const f = timeline([[{ event: 'reviewed', submitted_at: stamp(30) },
      event({ created_at: undefined, submitted_at: stamp(60) })]]);
    expect(f.run).toThrow(/created_at/);
  });
  it('continues past a full page of unrelated events to force-push evidence on the next page', () => {
    const f = timeline([Array.from({ length: 100 }, () => ({ event: 'reviewed', submitted_at: stamp(-30) })),
      [{ event: 'committed', committer: { date: stamp(-60) } }, event()]]);
    expect(f.run()).toEqual([stamp(30)]);
    expect(f.gh).toHaveBeenCalledTimes(2);
  });
  it('readForcePushes default reads issues/<n>/timeline?per_page=100', () => {
    const f = timeline([[]]); expect(f.run()).toEqual([]);
    expect(f.gh.mock.calls[0][0]).toEqual(['api', `repos/${REPO}/issues/17/timeline?per_page=100&page=1`]);
  });
  it.each([
    ['force-push event without a parseable created_at: throws', [event({ created_at: 'bad' })]],
    ['force-push event without created_at throws', [event({ created_at: undefined })]],
    ['force-push event with null created_at throws', [event({ created_at: null })]],
    ['force-push event with numeric created_at throws', [event({ created_at: 123 })]],
    ['timeline: page not an array throws', {}],
    ['timeline: page over 100 throws', Array.from({ length: 101 }, () => event())],
    ['timeline: non-object entry throws', [null]],
    ['timeline: array entry throws', [[]]],
    ['timeline: blank event type throws', [{ event: ' ' }]],
    ['timeline: non-string event type throws', [{ event: 123 }]],
  ])('%s', (_name, page) => {
    const f = timeline([page]); expect(f.run).toThrow(); expect(f.gh).toHaveBeenCalledTimes(1);
  });
  it('timeline request throws: throws', () => {
    const gh = vi.fn(() => { throw new Error('timeline timeout'); });
    expect(() => readForcePushes({ repo: REPO, number: 17 }, { gh })).toThrow('timeline timeout');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('timeline non-JSON: throws', () => {
    const gh = vi.fn(() => 'not JSON');
    expect(() => readForcePushes({ repo: REPO, number: 17 }, { gh })).toThrow();
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('timeline event missing its type throws instead of silently omitting force-push evidence', () => {
    const f = timeline([[event({ event: undefined })]]);
    expect(f.run).toThrow(); expect(f.gh).toHaveBeenCalledTimes(1);
  });
  it('oversized timeline names operator inspection as the fallback', () => {
    const f = timeline([Array.from({ length: 101 }, () => event())]);
    expect(f.run).toThrow(/operator.*inspection/); expect(f.gh).toHaveBeenCalledTimes(1);
  });
  it('timeline: full page 3 throws, no page 4 (over 3 pages)', () => {
    const f = timeline(Array.from({ length: 3 }, () => Array.from({ length: 100 }, () => event())));
    expect(f.run).toThrow(/cap/); expect(f.gh).toHaveBeenCalledTimes(3);
    expect(f.gh.mock.calls.map(([args]) => args[1])).toEqual([1, 2, 3].map(page =>
      `repos/${REPO}/issues/17/timeline?per_page=100&page=${page}`));
  });
  it('timeline: page 3 under 100 returns', () => {
    const f = timeline([Array.from({ length: 100 }, () => event()), Array.from({ length: 100 }, () => event()), [event()]]);
    expect(f.run()).toEqual(Array(201).fill(stamp(30))); expect(f.gh).toHaveBeenCalledTimes(3);
  });
  it('non-WE timeline repo makes 0 calls', () => {
    expect(typeof readForcePushes).toBe('function');
    const gh = vi.fn();
    expect(() => readForcePushes({ repo: 'other/repository', number: 17 }, { gh })).toThrow();
    expect(gh).not.toHaveBeenCalled();
  });
});
