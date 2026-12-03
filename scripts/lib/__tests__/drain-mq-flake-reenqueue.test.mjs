import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decideMqSameHead, mqSameHeadGuard } from '../drain-queue-safety.mjs';
import { readSettings } from '../settings-files.mjs';

vi.mock('../settings-files.mjs', async importOriginal => ({
  ...await importOriginal(), readSettings: vi.fn(() => ({ drain: {} })),
}));

const repo = 'fixture/drain', pr = 6215;
const head = 'a'.repeat(40), mergeCommit = 'b'.repeat(40);
const now = Date.parse('2026-11-01T14:00:00Z');
const MAX_JOBS = 10;
const testLog = 'FAIL test/shard.test.ts > adds numbers\nAssertionError: expected 2 to be 3\n';
const ceilingLog = 'heavy-admission-run-ceiling: command exceeded run ceiling\n';
const removal = (createdAt = '2026-11-01T13:45:00Z') => ({
  __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks', createdAt,
  beforeCommit: { oid: mergeCommit, parents: { nodes: [{ oid: 'c'.repeat(40) }, { oid: head }] } },
});
const added = createdAt => ({ __typename: 'AddedToMergeQueueEvent', createdAt });
const history = count => [
  removal(),
  ...(count >= 2 ? [added('2026-11-01T13:46:00Z'), removal('2026-11-01T13:50:00Z')] : []),
  ...(count >= 3 ? [added('2026-11-01T13:51:00Z'), removal('2026-11-01T13:55:00Z')] : []),
];

// Check-run IDs deliberately differ from Actions job IDs. Reruns retain the name
// and commit, but get a new identity and a later completion time.
const job = (id, name = `test-shard-${id}`, conclusion = 'failure', overrides = {}) => ({
  id: 1000 + id, name, head_sha: mergeCommit, status: 'completed', conclusion,
  started_at: '2026-11-01T13:30:00Z', completed_at: '2026-11-01T13:40:00Z',
  details_url: `https://github.com/${repo}/actions/runs/201/job/${id}`,
  output: { title: '', summary: '', text: '' }, ...overrides,
});
const rerun = (original, id, conclusion = 'success') => job(id, original.name, conclusion, {
  started_at: '2026-11-01T13:46:00Z',
  completed_at: conclusion === null ? null : '2026-11-01T13:49:00Z',
  status: conclusion === null ? 'in_progress' : 'completed',
});

// Same injected GitHub boundary as drain-mq-retry-infra-allowlist.test.mjs.
// setChecks models later API sightings without inventing a persisted retry ledger.
function fixture({ checks = [job(21)], events = history(1), mergeState = 'CLEAN',
  logText = testLog } = {}) {
  let currentChecks = checks;
  const posts = [], checkReads = [], unexpected = [];
  const exec = vi.fn((command, args) => {
    if (command !== 'gh') throw new Error('unexpected non-GitHub IO');
    if (args.some(arg => arg.includes('isInMergeQueue'))) {
      return JSON.stringify({ data: { repository: { pullRequest: {
        isInMergeQueue: false, headRefOid: head,
      } } } });
    }
    if (args.some(arg => arg.includes('timelineItems'))) {
      return JSON.stringify({ data: { repository: { pullRequest: { timelineItems: {
        nodes: events, pageInfo: { hasPreviousPage: false },
      } } } } });
    }
    if (args.includes('mergeStateStatus,headRefOid')) {
      return JSON.stringify({ headRefOid: head, mergeStateStatus: mergeState });
    }
    const endpoint = args.find(arg => arg.startsWith(`repos/${repo}/`));
    if (args.includes('POST')) {
      posts.push([...args]);
      if (args[0] === 'api' && args[1] === '-X' && args[2] === 'POST'
        && new RegExp(`^repos/${repo}/actions/runs/[1-9][0-9]*/rerun-failed-jobs$`).test(endpoint)) return '';
      unexpected.push(args);
      throw new Error('unexpected GitHub mutation');
    }
    if (endpoint?.startsWith(`repos/${repo}/commits/${mergeCommit}/check-runs?`)) {
      checkReads.push(endpoint);
      const query = new URLSearchParams(endpoint.split('?')[1]);
      if (query.get('filter') !== 'all') throw new Error('attempt history must use filter=all');
      const page = Number(query.get('page') ?? 1), limit = Number(query.get('per_page') ?? 100);
      return JSON.stringify({ total_count: currentChecks.length,
        check_runs: currentChecks.slice((page - 1) * limit, page * limit) });
    }
    if (/\/actions\/jobs\/\d+\/logs$/.test(endpoint ?? '')) return logText;
    if (endpoint?.startsWith(`repos/${repo}/actions/workflows/ci.yml/runs?`)) {
      const run = { id: 102, conclusion: 'success', status: 'completed',
        created_at: '2026-11-01T13:20:00Z', updated_at: '2026-11-01T13:20:00Z',
        path: '.github/workflows/ci.yml', head_branch: 'main', event: 'push' };
      return JSON.stringify({ total_count: 1, workflow_runs: [run] });
    }
    unexpected.push(args);
    throw new Error(`unexpected GitHub IO: ${args.join(' ')}`);
  });
  return { posts, checkReads, setChecks: value => { currentChecks = value; },
    guard: (extra = {}) => {
      const result = mqSameHeadGuard({ repo, pr, head, exec, now, quarantine: { readList: null }, ...extra });
      expect(unexpected).toEqual([]);
      return result;
    } };
}

function expectPosts(f, runs) {
  expect(f.posts).toEqual(runs.map(run => ['api', '-X', 'POST', `repos/${repo}/actions/runs/${run}/rerun-failed-jobs`]));
}
function expectRerunRetry(decision) {
  // The private reader's classification is observable through the public retry line.
  expect(decision.hold).toBe(false);
  expect(decision.line).toContain('rerun-green');
  expect(decision.line).toMatch(/rerun-confirmed flake/i);
}

describe('same-head MQ infrastructure retry cap of two', () => {
  const decide = (count, infra = 'infra') => decideMqSameHead({ pr, head,
    timeline: { nodes: history(count), hasPreviousPage: false }, mergeState: 'CLEAN',
    retryEvidence: { infra, mainGreen: true, mergeState: 'CLEAN' },
  });

  it('allows infrastructure retry 1/2 after the first failed_checks removal', () => {
    const decision = decide(1);
    expect(decision.hold).toBe(false);
    expect(decision.line).toContain('infra retry 1/2');
  });

  it('allows infrastructure retry 2/2 after re-addition and a second failure on the same head', () => {
    const decision = decide(2);
    expect(decision.hold).toBe(false);
    expect(decision.line).toContain('infra retry 2/2');
  });

  it('holds a third failed_checks removal with an operator inspection fallback', () => {
    const decision = decide(3);
    expect(decision.hold).toBe(true);
    expect(decision.line).toMatch(/3 removals on this head.*operator must inspect history and enqueue manually/);
  });

  it('holds non-infrastructure evidence at the first removal even with green main and CLEAN PR', () => {
    expect(decide(1, null).hold).toBe(true);
  });
});

describe('rerun-confirmed MQ flakes through mqSameHeadGuard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.stubEnv('VITEST', '');
    vi.stubEnv('WE_UNDER_TEST', '');
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

  it('never POSTs a rerun during a dry run and still holds with a visible dry-run reason', () => {
    const f = fixture({ checks: [job(21), job(22)], logText: testLog });
    const decision = f.guard({ dryRun: true });
    expect(decision.hold).toBe(true);
    expect(f.posts).toEqual([]);
    expect(decision.reason ?? decision.line).toMatch(/dry.?run/i);
  });

  it.each([['assertion failure', testLog], ['heavy-admission run ceiling', ceilingLog]])(
    'requests one rerun per Actions run on first sight of %s and holds visibly', (_name, logText) => {
      const f = fixture({ checks: [job(21), job(22)], logText });
      const decision = f.guard();
      expect(decision.hold).toBe(true);
      expectPosts(f, [201]);
      expect(decision.reason ?? decision.line).toMatch(/rerun requested/i);
      expect(f.checkReads).toHaveLength(1);
      expect(f.checkReads[0]).toContain('filter=all');
    });

  it('re-enqueues only after every failed job name has a later successful rerun on the merge commit', () => {
    const a = job(21), b = job(22), f = fixture({ checks: [a, b] });
    expect(f.guard().hold).toBe(true);
    // Deliberately unordered: later means completion time, not API array position.
    f.setChecks([rerun(b, 42), a, rerun(a, 41), b]);
    expectRerunRetry(f.guard());
    expectPosts(f, [201]);
  });

  it.each([['failed', 'failure'], ['still in progress', null]])(
    'holds when the same job rerun is %s and never POSTs a second rerun', (_name, conclusion) => {
      const a = job(21), f = fixture({ checks: [a] });
      expect(f.guard().hold).toBe(true);
      const initialPosts = [...f.posts];
      f.setChecks([a, rerun(a, 41, conclusion)]);
      expect(f.guard().hold).toBe(true);
      expect(f.posts).toEqual(initialPosts);
      expectPosts(f, [201]);
    });

  it('holds mixed evidence when one job reran green and another failed twice', () => {
    const a = job(21), b = job(22);
    const f = fixture({ checks: [a, b, rerun(a, 41), rerun(b, 42, 'failure')] });
    expect(f.guard().hold).toBe(true);
    expectPosts(f, []);
  });

  it.each([1, 3])('holds identical-timestamp parallel failures after only one succeeds, threshold %s', maxFailures => {
    vi.mocked(readSettings).mockReturnValue({ drain: { mqEjectAfterFailures: maxFailures } });
    try {
      const app = { slug: 'github-actions', id: 15368 };
      const a = job(21, 'test-shard (5)', 'failure', { app });
      const parallel = job(22, a.name, 'failure', { app });
      const carried = job(42, a.name, 'failure', { app });
      const f = fixture({ checks: [a, parallel, { ...rerun(a, 41), app }, carried] });
      const decision = f.guard();
      expect(decision.hold).toBe(true);
      expect(decision.reason ?? decision.line).toMatch(/operator must inspect/);
      expect(decision.line).not.toContain('rerun-confirmed flake');
      expectPosts(f, []);
    } finally {
      vi.mocked(readSettings).mockReturnValue({ drain: {} });
    }
  });

  it('never re-enqueues a real failure whose job failed twice, including repeated later sightings', () => {
    const a = job(21), f = fixture({ checks: [a, rerun(a, 41, 'failure')] });
    expect(f.guard().hold).toBe(true);
    expect(f.guard().hold).toBe(true);
    expectPosts(f, []);
  });

  it('holds rerun-green evidence when the PR merge state is not CLEAN', () => {
    const a = job(21), f = fixture({ checks: [a, rerun(a, 41)], mergeState: 'BLOCKED' });
    const decision = f.guard();
    expect(decision.hold).toBe(true);
    expect(decision.reason ?? decision.line).toMatch(/not CLEAN.*BLOCKED/);
    expectPosts(f, []);
  });

  it('holds a third same-head removal even when the last merge commit has rerun-green evidence', () => {
    const a = job(21), f = fixture({ checks: [a, rerun(a, 41)], events: history(3) });
    const decision = f.guard();
    expect(decision.hold).toBe(true);
    expect(decision.line).toMatch(/3 removals on this head/);
    expectPosts(f, []);
  });

  describe('mqEjectAfterFailures', () => {
    const app = { slug: 'github-actions', id: 15368 };
    const gh = check => ({ ...check, app });
    const second = (original, id, conclusion) => gh({ ...rerun(original, id, conclusion),
      started_at: '2026-11-01T13:50:00Z', completed_at: conclusion === null ? null : '2026-11-01T13:52:00Z' });
    const chain = (...conclusions) => {
      const a = gh(job(21));
      return [a, gh(rerun(a, 41, conclusions[0])), ...(conclusions[1] !== undefined ? [second(a, 61, conclusions[1])] : [])];
    };

    // The environment may only tighten this key, so raising it is a settings-file (tool/platform) change.
    const setting = value => vi.mocked(readSettings).mockReturnValue({ drain: { mqEjectAfterFailures: value } });
    afterEach(() => vi.mocked(readSettings).mockReturnValue({ drain: {} }));

    it('the environment cannot raise it: env 3 leaves F,F,S held', () => {
      vi.stubEnv('WE_DRAIN_MQ_EJECT_AFTER_FAILURES', '3');
      expect(fixture({ checks: chain('failure', 'success') }).guard().hold).toBe(true);
    });

    it('mqEjectAfterFailures 3 re-enqueues after F,F,S as a rerun-confirmed flake', () => {
      setting(3);
      const f = fixture({ checks: chain('failure', 'success') });
      expectRerunRetry(f.guard());
      expectPosts(f, []);
    });

    it('mqEjectAfterFailures 3 requests only the second attempt after F,F and holds F,F,F', () => {
      setting(3);
      const f = fixture({ checks: chain('failure') });
      expect(f.guard().hold).toBe(true);
      expectPosts(f, [201]);
      const h = fixture({ checks: [...chain('failure', 'failure'), second(job(21), 81, 'success')] });
      expect(h.guard().hold).toBe(true);
      expectPosts(h, []);
    });

    it('the default of 1 holds F,F,S and logs the shadow verdict', () => {
      const f = fixture({ checks: chain('failure', 'success') });
      const decision = f.guard();
      expect(decision.hold).toBe(true);
      expect(decision.reason ?? decision.line).toContain('mq-flake-shadow: actual=hold at3=confirmed failures=2');
      expectPosts(f, []);
    });

    it('the shadow token also rides on a retry line', () => {
      const f = fixture({ checks: chain('success') });
      const decision = f.guard();
      expectRerunRetry(decision);
      expect(decision.line).toContain('mq-flake-shadow: actual=confirmed at3=confirmed');
    });

    it('refused chain evidence at 3 holds with a reason instead of falling back to main-red retry', () => {
      setting(3);
      const noApp = chain('failure', 'success').map(c => ({ ...c, app: undefined }));
      const f = fixture({ checks: noApp });
      const decision = f.guard();
      expect(decision.hold).toBe(true);
      expect(decision.reason ?? decision.line).toMatch(/operator must inspect/);
      expectPosts(f, []);
    });

    it('classifies the key as a safety setting so the environment may only tighten it', async () => {
      const { classify, directionFor } = await import('../settings-safe-direction.mjs');
      expect(classify('drain', 'mqEjectAfterFailures')).toBe('safety');
      expect(directionFor('drain', 'mqEjectAfterFailures').safe).toBe('min');
    });

    it.each(['5', 'x', '0'])('an invalid env value %s falls back to the default of 1', value => {
      vi.stubEnv('WE_DRAIN_MQ_EJECT_AFTER_FAILURES', value);
      const f = fixture({ checks: chain('failure', 'success') });
      expect(f.guard().hold).toBe(true);
    });
  });

  it('requests one run rerun for ten candidates at the failed-job bound', () => {
    const checks = Array.from({ length: MAX_JOBS }, (_, i) => job(21 + i));
    const f = fixture({ checks });
    expect(f.guard().hold).toBe(true);
    expectPosts(f, [201]);
  });

  it('fails closed above the ten-job bound with an operator fallback and bounded rerun cost', () => {
    const f = fixture({ checks: Array.from({ length: MAX_JOBS + 1 }, (_, i) => job(21 + i)) });
    const decision = f.guard();
    expect(decision.hold).toBe(true);
    expect(decision.reason ?? decision.line).toMatch(/10-job limit.*operator must inspect/);
    expect(f.posts.length).toBeLessThanOrEqual(MAX_JOBS);
  });

  it('fails closed when a successful same-name check belongs to a different commit', () => {
    const a = job(21), f = fixture({ checks: [a, { ...rerun(a, 41), head_sha: 'd'.repeat(40) }] });
    expect(f.guard().hold).toBe(true);
  });

  it('fails closed when the only successful same-name check predates the failed attempt', () => {
    const a = job(21), f = fixture({ checks: [a, { ...rerun(a, 41),
      started_at: '2026-11-01T13:25:00Z', completed_at: '2026-11-01T13:29:00Z' }] });
    expect(f.guard().hold).toBe(true);
  });
});
