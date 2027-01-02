import { gqlAccount } from '../lib/__tests__/helpers/our-account-facts.mjs';
import { describe, it, expect, vi } from 'vitest';
import { prestagePorts } from './fixtures/merge-ai-prs-fake-ports.mjs';
import { runInProcess } from './fixtures/merge-ai-prs-cli-harness.mjs';
import { createPrestageWorld } from './fixtures/merge-ai-prs-prestage-world.mjs';
vi.mock('node:child_process', async () => (await import('./fixtures/merge-ai-prs-cli-harness.mjs')).childProcessMock);
// Allow the CLI's label-lag repolls and fresh imports under Vitest's async test timer.
vi.setConfig({ testTimeout: 120_000 });
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { canConsumePrestagedAdmission, prestageFixClaimHeld } from '../merge-ai-prs.mjs';
import { reserve } from '../readiness/file-locks.mjs';
import { fixDispatchResource } from '../conveyor/fix-claim-store.mjs';
import { readLiveFixClaim } from '../conveyor/fix-procedure.mjs';
import { createPrestageCache, resolvePrestageSettings, enqueuePrestage } from '../lib/drain-prestage.mjs';
import { parseMqFailureRoute } from '../lib/mq-failure-route.mjs';
import { buildLedgerEvent, EVENT_TYPES } from '../lib/verdict-ledger.mjs';
import { createAsyncShadow } from '../lib/drain-async-shadow.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'merge-ai-prs.mjs');
const sha = 'a'.repeat(40);
const prestageWorld = createPrestageWorld((argv, options) => runInProcess(argv, { ...options, ports: prestagePorts }));
const world = (fn, options) => prestageWorld(fn, { slug: 'web-everything/web-everything', ...options });

async function overlapWorld(fn) {
  vi.useFakeTimers({ toFake:['Date'] });
  vi.setSystemTime(new Date('2026-11-27T19:00:00Z'));
  try {
    await world(async context => {
      const { pr } = context;
      pr.files[0].additions = 100;
      pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
      pr.readyAt = '2026-11-27T18:59:00Z';
      pr.peers = [{ ...structuredClone(pr), number:43, id:'PR_WAITER', headRefOid:'d'.repeat(40), headRefName:'lane/waiter',
        files:[{path:'README.md',changeType:'MODIFIED',additions:1}],
        commits:[{oid:'d'.repeat(40),messageHeadline:'Waiter',authors:[{name:'Claude',email:'noreply@anthropic.com'}]}],
        comments:[{author:{login:'chalbert', ...gqlAccount('chalbert')},body:'<!-- reviewed-sha: '+ 'd'.repeat(40) +' -->',createdAt:new Date().toISOString()}],
        statusCheckRollup:[{name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:'d'.repeat(40)}] }];
      pr.mqTimeline = [{ __typename:'RemovedFromMergeQueueEvent', reason:'failed_checks', createdAt:'2026-11-27T18:30:00Z',
        beforeCommit:{oid:'b'.repeat(40),parents:{nodes:[{oid:'c'.repeat(40)},{oid:sha}]}} }];
      await fn(context);
    }, { overlapYield:true });
  } finally { vi.useRealTimers(); }
}

describe('real drain pre-stage path', () => {
  it('a confirmed same-head hold releases its overlap waiter in the same pass', () => overlapWorld(async ({ run }) => {
    const next = await run();
    expect(next.report.enqueueOutcomes, next.stderr).toMatchObject([
      {num:42,kind:'mq-same-head-failed',cause:'head-failed',headSha:sha}, {num:43,outcome:'enqueued'},
    ]);
    expect(next.report.deferred).toEqual([]);
    expect(next.calls.filter(a => a.some(x => x.includes('timelineItems(')) && a.includes('number=42'))).toHaveLength(1);
    expect(next.calls.filter(a => a.some(x => x.includes('enqueuePullRequest')))).toHaveLength(1);
    expect(next.stderr.split('\n').filter(line => line.includes('overlap-yield released:'))).toEqual([
      expect.stringContaining(`#43 no longer yields to #42 (mq-same-head-failed head-failed at ${sha.slice(0,12)})`),
    ]);
  }));
  it('an unknown same-head hold preserves its overlap waiter', () => overlapWorld(async ({ pr, run }) => {
    pr.mqTimelineErrors = true;
    const next = await run();
    expect(next.report.enqueueOutcomes).toMatchObject([{num:42,kind:'mq-same-head-failed',cause:'unknown'}]);
    expect(next.report.deferred).toMatchObject([{num:43,waitOn:['overlap-yield:#42']}]);
    expect(next.calls.filter(a => a.some(x => x.includes('enqueuePullRequest')))).toHaveLength(0);
    expect(next.stderr).not.toContain('overlap-yield released:');
  }));
  it('a removal bound to an older head leaves overlap yield unchanged', () => overlapWorld(async ({ pr, run }) => {
    pr.mqTimeline[0].beforeCommit.parents.nodes[1].oid = 'e'.repeat(40);
    const next = await run();
    expect(next.report.enqueueOutcomes).toMatchObject([{num:42,outcome:'enqueued'}]);
    expect(next.report.deferred).toMatchObject([{num:43,waitOn:['overlap-yield:#42']}]);
    expect(next.calls.filter(a => a.some(x => x.includes('enqueuePullRequest')))).toHaveLength(1);
    expect(next.stderr).not.toContain('overlap-yield released:');
  }));
  it.each(['check-runs', 'status'])('fresh cascade revalidation refuses unreadable %s evidence', endpoint => world(async ({pr,run}) => {
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.unreadableCheckRows = endpoint;
    const next = await run();
    expect(next.calls.some(a => a.some(x => x.includes(`/commits/${sha}/${endpoint}?`)))).toBe(true);
    expect(next.report.revalidationAborted, next.stderr).toEqual(expect.arrayContaining([
      expect.objectContaining({num:42,reason:expect.stringContaining('could not re-read the PR fresh')}),
    ]));
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
  }));

  it.each(['dependency-held', 'cascade', 'prestage'])('shadow adds zero gh calls compared with off (%s)', async path => {
    const traces = [];
    for (const shadowMode of ['off', 'shadow']) {
      await world(async ({pr,run,dir,coord}) => {
        if (path === 'dependency-held') {
          pr.body += '\n<!-- lane-manifest:begin -->\n```json\n' + JSON.stringify({
            item:'xabc123', repos:[{repo:'we',ref:pr.headRefName}], blockedBy:[], stackParents:['xpar123'],
          }) + '\n```\n<!-- lane-manifest:end -->';
        }
        const calls = [];
        if (path === 'prestage') {
          const prepared = (await run(false, { shadowMode }));
          expect(prepared.stderr).toContain('eligible=true');
          calls.push(...prepared.calls);
        }
        pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
        const next = (await run(path === 'prestage', { shadowMode }));
        calls.push(...next.calls);
        expect(next.stderr).not.toContain('commits-degraded');
        expect(calls.some(a => a.includes('--paginate') && a.includes('--slurp')
          && a.some(v => v.includes('commits(first:100')))).toBe(true);
        if (path === 'dependency-held') {
          expect(next.report.deferred, next.stderr).toEqual(expect.arrayContaining([
            expect.objectContaining({num:42,waitOn:['xpar123']}),
          ]));
          expect(next.report.enqueueOutcomes ?? []).toEqual([]);
          // Off's no-op still evaluates its arguments: equality alone could miss
          // the same accidental readyInfoOf/label read in BOTH modes.
          expect(calls.filter(a => a[0] === 'api' && a.some(x => x.includes('/issues/42/events')))).toEqual([]);
          if (shadowMode === 'shadow') {
            const rows = JSON.parse(readFileSync(join(coord, 'drain-async-shadow', 'state.json'), 'utf8')).records;
            expect(rows).toEqual([expect.objectContaining({num:42,headSha:sha,actualEnqueueAt:null})]);
          }
        } else {
          expect(next.report.enqueueOutcomes).toMatchObject([{num:42,outcome:'enqueued'}]);
          if (path === 'prestage') expect(next.report.prestaged).toBe(true);
        }
        // Fixture roots differ; preserve every gh argument and its ordering.
        traces.push(calls.filter(a => a[0] !== 'git').map(a => a.map(x => x.replaceAll(dir, '<fixture>'))));
      });
    }
    expect(traces[1]).toEqual(traces[0]);
  });

  it.each([false, true])('scoped drain preserves another PR pending timing (prestage: %s)', green => world(async ({pr,run,coord,slug}) => {
    const dir = join(coord, 'drain-async-shadow');
    const other = { repo: slug, num: 43, headSha: 'b'.repeat(40) };
    if (green) expect((await run(false, { shadowMode:'shadow' })).stderr).toContain('eligible=true');
    const firstSeen = Date.now() - 1000;
    const target = { repo: slug, num: 42, headSha: sha };
    createAsyncShadow({ mode: 'shadow', dir, now: () => firstSeen }).observePass({ candidates: [target, other] });
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    expect((await run(green, { shadowMode:'shadow' })).report.enqueueOutcomes).toMatchObject([{num:42,outcome:'enqueued'}]);
    const pending = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')).records.find(row => row.num === 43);
    expect(pending).toMatchObject({ wouldEnqueueAt: firstSeen, readyNotReached: 0, actualEnqueueAt: null });
    expect(pending.retired).not.toBe(true);
    createAsyncShadow({ mode: 'shadow', dir }).recordActual(other);
    const rows = readFileSync(join(dir, 'shadow.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(rows).toHaveLength(2);
    expect(rows.find(row => row.num === 42)).toMatchObject({ headSha: sha, actualEnqueueAt: expect.any(Number) });
    expect(rows.find(row => row.num === 43)).toMatchObject({ wouldEnqueueAt: firstSeen, actualEnqueueAt: expect.any(Number) });
  }));
  it('a drain run with json=true and WE_ASYNC_DRAIN=shadow writes rows with unchanged stdout', () => world(async ({pr,run,coord}) => {
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(false, { shadowMode:'shadow' }));
    expect(JSON.parse(next.stdout)).toEqual(next.report);
    expect(next.report.enqueueOutcomes).toMatchObject([{num:42,outcome:'enqueued'}]);
    const rows = readFileSync(join(coord, 'drain-async-shadow', 'shadow.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(rows).toEqual([expect.objectContaining({num:42,headSha:sha,actualEnqueueAt:expect.any(Number)})]);
  }));
  it('prestage enqueue records shadow timing', () => world(async ({pr,run,coord}) => {
    expect((await run(false, { shadowMode:'shadow' })).stderr).toContain('eligible=true');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true, { shadowMode:'shadow' }));
    expect(next.report).toMatchObject({prestaged:true,enqueueOutcomes:[{num:42,outcome:'enqueued'}]});
    const rows = readFileSync(join(coord, 'drain-async-shadow', 'shadow.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(rows).toEqual([expect.objectContaining({num:42,headSha:sha,actualEnqueueAt:expect.any(Number)})]);
    expect(rows[0].actualEnqueueAt).toBeGreaterThanOrEqual(rows[0].wouldEnqueueAt);
    expect(rows[0].deltaMs).toBe(rows[0].actualEnqueueAt - rows[0].wouldEnqueueAt);
    expect(next.calls.filter(a => a.some(x => x.includes('enqueuePullRequest')))).toHaveLength(1);
  }));
  it.each([false, true])('drain wiring records enqueue refusal kind in shadow reasons (prestage: %s)', green => world(async ({pr,run,coord}) => {
    if (green) expect((await run(false, { shadowMode:'shadow' })).stderr).toContain('eligible=true');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.mqTimeline = [{ __typename:'RemovedFromMergeQueueEvent', reason:'failed_checks', createdAt:'2026-11-01T12:00:00Z',
      beforeCommit:{oid:'b'.repeat(40),parents:{nodes:[{oid:'c'.repeat(40)},{oid:sha}]}} }];
    const next = (await run(green, { shadowMode:'shadow' }));
    expect(next.report.enqueueOutcomes).toMatchObject([{outcome:'not-enqueued',kind:'mq-same-head-failed'}]);
    const summaries = readFileSync(join(coord, 'drain-async-shadow', 'summary.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(summaries.at(-1).reasons).toEqual({'mq-same-head-failed':1});
  }));
  // The merge owner command, run by the whole pass. `merge-owner` is a fake program; this local repo's rows carry no slug.
  it.each([false, true])('the merge owner command: another name leaves the request untouched, its own name lets it go (green event: %s)', green => world(async ({pr,run,slug}) => {
    if (green) expect((await run()).stderr).toContain('eligible=true');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    let answer = 'other', asked = 0;
    prestagePorts['merge-owner'] = () => { asked++; return { status: 0, stdout: answer + '\n', stderr: '' }; };
    vi.stubEnv('WE_MERGE_OWNER_COMMAND', '["/x/merge-owner"]');
    vi.stubEnv('WE_MERGE_OWNER_REPOS', JSON.stringify([slug.toUpperCase()]));
    const sent = next => next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')));
    try {
      const held = await run(green);
      expect([sent(held), asked > 0]).toEqual([false, true]);
      expect(held.report.failed ?? []).toEqual([]);
      expect(JSON.stringify(held.report.enqueueOutcomes ?? [])).not.toContain('not-enqueued');
      expect(held.stderr).toContain('merge held');
      answer = 'drain';
      expect(sent(await run(green))).toBe(true);
    } finally { delete prestagePorts['merge-owner']; vi.unstubAllEnvs(); }
  }));
  // The answer changes between the question before the pre-landing writes and the one at the call itself.
  it.each(['github-merge-queue', 'drain-direct'])('the merge owner command refuses at the call: nothing is recorded against the request (%s)', strategy => world(async ({pr,run,dir}) => {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ mergeDelivery: { strategy } }));
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.mergeStateStatus = 'CLEAN';
    let asked = 0;
    prestagePorts['merge-owner'] = () => ({ status: 0, stdout: asked++ ? 'other\n' : 'drain\n', stderr: '' });
    vi.stubEnv('WE_MERGE_OWNER_COMMAND', '["/x/merge-owner"]');
    try {
      const next = await run();
      expect(asked, next.stderr).toBe(2);
      expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')) || (a.includes('pr') && a.includes('merge')))).toBe(false);
      expect(next.report.failed ?? []).toEqual([]);
      expect(JSON.stringify(next.report.enqueueOutcomes ?? [])).not.toContain('not-enqueued');
      expect(next.stderr).toContain('merge held');
    } finally { delete prestagePorts['merge-owner']; vi.unstubAllEnvs(); }
  }));
  it('a this-repo direct merge names in the call the repository it asked about, also when GH_REPO says another one', () => world(async ({pr,run,dir,slug}) => {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ mergeDelivery: { strategy: 'drain-direct' } }));
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.mergeStateStatus = 'CLEAN';
    prestagePorts['merge-owner'] = () => ({ status: 0, stdout: 'drain\n', stderr: '' });
    vi.stubEnv('WE_MERGE_OWNER_COMMAND', '["/x/merge-owner"]');
    vi.stubEnv('WE_MERGE_OWNER_REPOS', JSON.stringify([slug]));
    // The follow-up job a landed request starts is not part of this test.
    prestagePorts.node = () => ({ status: 0, stdout: '', stderr: '' });
    try {
      const next = await run(false, { ghRepo: 'frontier-ui/frontierui' });
      const merges = next.calls.filter(a => a.includes('pr') && a.includes('merge'));
      expect(merges.length, next.stderr).toBe(1);
      expect(merges[0].join(' ')).toContain(`--repo ${slug} `);
    } finally { delete prestagePorts['merge-owner']; delete prestagePorts.node; vi.unstubAllEnvs(); }
  }));
  // A call that names no repository goes where GH_REPO says: the pass sets that to the checkout's own repository.
  it.each(['github-merge-queue', 'drain-direct'])('every request call of a this-repo pass goes to its own repository, also when GH_REPO says another one (%s)', strategy => world(async ({pr,run,dir,slug}) => {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ mergeDelivery: { strategy } }));
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.mergeStateStatus = 'CLEAN';
    prestagePorts.node = () => ({ status: 0, stdout: '', stderr: '' });
    try {
      const next = await run(false, { ghRepo: 'frontier-ui/frontierui' });
      expect(next.report.failed ?? [], next.stderr).toEqual([]);
      const where = readFileSync(join(dir, 'calls.jsonl.where'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
      expect(where.length).toBeGreaterThan(0);
      expect([...new Set(where)]).toEqual([slug]);
    } finally { delete prestagePorts.node; }
  }));
  // `main` may be handed an env of its own, not the process environment: it gets the repository too.
  it.each([
    ['github-merge-queue', undefined], ['drain-direct', undefined],
    ['github-merge-queue', { MADE_UP_MAIN_ONLY: '1' }], ['drain-direct', { MADE_UP_MAIN_ONLY: '1' }],
  ])('without GH_REPO too, also when the tool has another default repository (%s, own env for main: %j)', (strategy, mainOnlyEnv) => world(async ({pr,run,dir,slug}) => {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ mergeDelivery: { strategy } }));
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.mergeStateStatus = 'CLEAN';
    prestagePorts.node = () => ({ status: 0, stdout: '', stderr: '' });
    vi.stubEnv('PRESTAGE_GH_DEFAULT', 'frontier-ui/frontierui');
    vi.stubEnv('GH_REPO', undefined);
    try {
      const next = await run(false, { mainOnlyEnv });
      expect(next.report.failed ?? [], next.stderr).toEqual([]);
      expect(next.calls.filter(a => a[0] === 'repo' && a[1] === 'view' && a.includes('url')), next.stderr).toEqual([]);
      const creates = next.calls.filter(a => a[0] === 'label' && a[1] === 'create');
      expect(creates.length).toBeGreaterThan(0);
      expect(creates.every(a => a.includes('--repo') && a[a.indexOf('--repo') + 1] === slug)).toBe(true);
      const where = readFileSync(join(dir, 'calls.jsonl.where'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
      expect(where.length).toBeGreaterThan(0);
      expect([...new Set(where)]).toEqual([slug]);
    } finally { delete prestagePorts.node; vi.unstubAllEnvs(); }
  }));
  it('a this-repo pass reads the API freeze with a legacy chalbert origin', () => world(async ({pr,run,slug}) => {
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.mergeStateStatus = 'CLEAN';
    const text = JSON.stringify({ frozen:false });
    const blob = createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0${text}`).digest('hex');
    const paths = [];
    const gh = prestagePorts.gh;
    prestagePorts.gh = (args, env, input) => {
      const path = args.find(a => a.startsWith('repos/'));
      if (args.includes('-i') && path) {
        paths.push(path);
        let body;
        if (path.includes('/git/ref/heads/')) body = { object:{ sha } };
        else if (path.includes('/git/commits/')) body = { tree:{ sha:'freezeTree' } };
        else if (path.includes('/git/trees/')) body = { truncated:false, tree:[{path:'red-main-freeze.json', type:'blob', mode:'100644', sha:blob}] };
        else if (path.includes('/contents/red-main-freeze.json')) body = { type:'file', encoding:'base64', size:Buffer.byteLength(text), sha:blob, content:Buffer.from(text).toString('base64') };
        else if (path.includes('/compare/')) body = { files:pr.files.map(f => ({filename:f.path, status:'modified'})) };
        else throw new Error(`Unexpected safety read: ${path}`);
        return { status:0, stdout:'HTTP/2 200 OK\n\n' + JSON.stringify(body), stderr:'' };
      }
      return gh(args, env, input);
    };
    vi.stubEnv('PRESTAGE_ORIGIN', 'chalbert/web-everything');
    vi.stubEnv('WE_DRAIN_READS_SOURCE', 'api');
    vi.stubEnv('WE_DRAIN_RED_MAIN_HOLD', 'off');
    vi.stubEnv('GH_REPO', undefined);
    try {
      const next = await run(false, { redMainFreeze:true });
      expect(paths).toContain(`repos/${slug}/contents/red-main-freeze.json?ref=${sha}`);
      expect(paths.every(path => path.startsWith(`repos/${slug}/`))).toBe(true);
      expect(next.stderr).not.toContain('repo-mismatch');
      expect(next.report.enqueueOutcomes, next.stderr).toMatchObject([{num:42,outcome:'enqueued'}]);
    } finally { prestagePorts.gh = gh; vi.unstubAllEnvs(); }
  }));
  // The settings are only in the env handed to `main`: the question at the call must read that one.
  it.each(['github-merge-queue', 'drain-direct'])('the merge owner setting given to main alone is asked at the call too (%s)', strategy => world(async ({pr,run,dir}) => {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ mergeDelivery: { strategy } }));
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.mergeStateStatus = 'CLEAN';
    let asked = 0;
    prestagePorts['merge-owner'] = () => ({ status: 0, stdout: asked++ ? 'other\n' : 'drain\n', stderr: '' });
    try {
      const next = await run(false, { mainOnlyEnv: { WE_MERGE_OWNER_COMMAND: '["/x/merge-owner"]' } });
      expect(asked, next.stderr).toBe(2);
      expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')) || (a.includes('pr') && a.includes('merge')))).toBe(false);
    } finally { delete prestagePorts['merge-owner']; }
  }));
  it('a pass that merges nothing still reports a required and missing merge owner command', () => world(async ({run}) => {
    vi.stubEnv('WE_MERGE_OWNER_REQUIRED', '1');
    try { expect((await run()).stderr).toContain('MERGE OWNER CHECK IS NOT SET'); }
    finally { vi.unstubAllEnvs(); }
  }));
  it('the merge owner command is not run for a repository it does not speak for', () => world(async ({pr,run}) => {
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    let asked = 0;
    prestagePorts['merge-owner'] = () => { asked++; return { status: 0, stdout: 'other\n', stderr: '' }; };
    vi.stubEnv('WE_MERGE_OWNER_COMMAND', '["/x/merge-owner"]');
    vi.stubEnv('WE_MERGE_OWNER_REPOS', '["frontier-ui/frontierui"]');
    try {
      const next = await run();
      expect([next.calls.some(a => a.some(x => x.includes('enqueuePullRequest'))), asked]).toEqual([true, 0]);
    } finally { delete prestagePorts['merge-owner']; vi.unstubAllEnvs(); }
  }));
  it('both enqueue sites use one local helper that guards before the only mergeStrategy.enqueue call', () => {
    // The local helper is not exported; pin its wiring here and exercise each caller below.
    const source = readFileSync(script, 'utf8');
    expect(source).toMatch(/import\s*\{[^}]*\bmqSameHeadGuard\b[^}]*\}\s*from\s*['"]\.\/lib\/drain-queue-safety\.mjs['"]/);
    const hook = source.match(/enqueue:\s*\(c,\s*sha,\s*entry\)\s*=>\s*(\w+)\(c,\s*sha,/);
    expect(hook, 'prestage enqueue hook must call a shared local helper').not.toBeNull();
    const helperName = hook[1];
    expect(source).toMatch(new RegExp(`return\\s+${helperName}\\(c,\\s*traceHeadSha,`));
    // Accept a function declaration or a local arrow function, without fixing its name.
    const definition = source.match(new RegExp(`^([ \\t]*)(?:function\\s+${helperName}\\([^\\n]*|const\\s+${helperName}\\s*=\\s*[^\\n]*)\\{[ \\t]*$`, 'm'));
    expect(definition, 'shared enqueue helper must be local to the drain').not.toBeNull();
    const start = definition.index + definition[0].length;
    const end = source.indexOf(`\n${definition[1]}}`, start);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);
    expect(body).toMatch(/\bmqSameHeadGuard\s*\(/);
    expect(body).toMatch(/if\s*\([^)]*\.hold\s*\)\s*(?:\{\s*)?return\s*\{/);
    expect(body).toMatch(/enqueued:\s*false/);
    expect(body).toMatch(/kind:\s*['"]mq-same-head-failed['"]/);
    expect(body).toMatch(/reason:\s*\w+\.line/);
    expect(body.indexOf('mqSameHeadGuard(')).toBeLessThan(body.indexOf('mergeStrategy.enqueue('));
    expect(body.match(/mergeStrategy\.enqueue\s*\(/g)).toHaveLength(1);
    expect((source.slice(0, definition.index) + source.slice(end)).match(/mergeStrategy\.enqueue\s*\(/g) || []).toHaveLength(0);
  });
  it.each([false, true])('same-head failed_checks holds without enqueueing through the cascade/prestage path (green event: %s)', green => world(async ({pr,run}) => {
    if (green) expect((await run()).stderr).toContain('eligible=true');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.mqTimeline = [{ __typename:'RemovedFromMergeQueueEvent', reason:'failed_checks', createdAt:'2026-11-01T12:00:00Z',
      beforeCommit:{oid:'b'.repeat(40),parents:{nodes:[{oid:'c'.repeat(40)},{oid:sha}]}} }];
    const next = (await run(green));
    const line = `mq-same-head-failed: #42 head ${sha} — failed_checks`;
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
    expect(next.stderr).toContain(line);
    expect(next.calls.filter(a => a.some(x => x.includes('timelineItems(')))).toHaveLength(1);
  }));
  it.each([false, true])('manual removal permits re-enqueue through the cascade/prestage path (green event: %s)', green => world(async ({pr,run}) => {
    if (green) expect((await run()).stderr).toContain('eligible=true');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.mqTimeline = [{ __typename:'RemovedFromMergeQueueEvent', reason:'manual', createdAt:'2026-11-01T12:00:00Z',
      beforeCommit:{oid:'b'.repeat(40),parents:{nodes:[{oid:'c'.repeat(40)},{oid:sha}]}} }];
    const next = (await run(green));
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(true);
    expect(next.calls.filter(a => a.some(x => x.includes('timelineItems(')))).toHaveLength(2);
  }));
  it.each([false, true])('a human same-head re-enqueue preserves already-queued recording through cascade/prestage (green event: %s)', green => world(async ({pr,run,coord,ledger,slug}) => {
    if (green) expect((await run()).stderr).toContain('eligible=true');
    mkdirSync(ledger, { recursive: true });
    const ledgerFile = join(ledger, `${slug.replace('/', '-')}.jsonl`);
    writeFileSync(ledgerFile, JSON.stringify(buildLedgerEvent({ type: EVENT_TYPES.HOLD, repo: slug, pr: 42, at: new Date().toISOString(),
      source: 'merge-ai-prs', declaredActor: 'drain', reasonCode: 'ci-red', holdSource: 'drain' })) + '\n');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.inQueue = true;
    pr.mqTimeline = [{ __typename:'RemovedFromMergeQueueEvent', reason:'failed_checks', createdAt:'2026-11-01T12:00:00Z',
      beforeCommit:{oid:'b'.repeat(40),parents:{nodes:[{oid:'c'.repeat(40)},{oid:sha}]}} }];
    const next = (await run(green));
    expect(next.report.enqueueOutcomes).toEqual(expect.arrayContaining([expect.objectContaining({num:42,outcome:'enqueued',already:true})]));
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
    expect(next.stderr).not.toContain('mq-same-head-failed');
    expect(next.calls.filter(a => a.some(x => x.includes('timelineItems(')))).toHaveLength(0);
    const queueState = JSON.parse(readFileSync(join(coord, 'drain-merge-queue-followups.json'), 'utf8'));
    expect(queueState.pending).toEqual(expect.arrayContaining([expect.objectContaining({num:42,headSha:sha})]));
    const facts = readFileSync(ledgerFile, 'utf8').trim().split('\n').map(JSON.parse);
    expect(facts.filter(f => f.type === EVENT_TYPES.RELEASE)).toEqual([
      expect.objectContaining({pr:42,reasonCode:'ci-red',holdSource:'drain'}),
    ]);
  }));
  it.each([false, true])('a concurrent queue failure cannot turn already-queued admission into a fresh enqueue (green event: %s)', green => world(async ({pr,run}) => {
    if (green) expect((await run()).stderr).toContain('eligible=true');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.inQueue = true;
    pr.loseQueueAfterAdmission = true;
    pr.mqTimeline = [{ __typename:'RemovedFromMergeQueueEvent', reason:'failed_checks', createdAt:'2026-11-01T12:00:00Z',
      beforeCommit:{oid:'b'.repeat(40),parents:{nodes:[{oid:'c'.repeat(40)},{oid:sha}]}} }];
    const next = (await run(green));
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
    expect(next.stderr).toContain('mq-same-head-failed');
    expect(next.calls.some(a => a.some(x => x.includes('timelineItems(')))).toBe(true);
  }));
  it.each([false, true])('a force-push cannot erase an unbound failure through cascade/prestage (green event: %s)', green => world(async ({pr,run}) => {
    if (green) expect((await run()).stderr).toContain('eligible=true');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    pr.mqTimeline = [
      { __typename:'RemovedFromMergeQueueEvent', reason:'ci_failure', createdAt:'2026-11-01T12:00:00Z', beforeCommit:null },
      { __typename:'HeadRefForcePushedEvent', createdAt:'2026-11-01T13:00:00Z', beforeCommit:{oid:'c'.repeat(40)}, afterCommit:{oid:sha} },
    ];
    const next = (await run(green));
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
    expect(next.stderr).toContain('mq-same-head-failed');
  }));
  it.each(['--repos=frontier-ui/frontierui', '--repos=frontierui'])('a green event cannot enqueue WE#42 outside %s', scope => world(async ({pr,run,coord}) => {
    expect((await run()).stderr).toContain('eligible=true');
    const cacheDir = join(coord, 'drain-prestage');
    const file = join(cacheDir, readdirSync(cacheDir)[0]);
    const prepared = readFileSync(file, 'utf8');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true, { thisRepo:false, args:[scope] }));
    expect(next.report.prestaged).not.toBe(true);
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
    expect(readFileSync(file, 'utf8')).toBe(prepared);
  }, {slug:'web-everything/web-everything'}));
  it('a green event under --this-repo --base=release cannot consume main preparation', () => world(async ({pr,run,coord}) => {
    expect((await run()).stderr).toContain('eligible=true');
    const cacheDir = join(coord, 'drain-prestage');
    const file = join(cacheDir, readdirSync(cacheDir)[0]);
    const prepared = readFileSync(file, 'utf8');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true, { args:['--base=release'] }));
    expect(next.report.prestaged).not.toBe(true);
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
    expect(readFileSync(file, 'utf8')).toBe(prepared);
  }));
  it('a green event preserves preparation without enqueueing outside --label', () => world(async ({pr,run,coord}) => {
    expect((await run()).stderr).toContain('eligible=true');
    const cacheDir = join(coord, 'drain-prestage');
    const file = join(cacheDir, readdirSync(cacheDir)[0]);
    const prepared = readFileSync(file, 'utf8');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true, { args:['--label=other'] }));
    expect(next.report.prestaged).not.toBe(true);
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
    expect(readFileSync(file, 'utf8')).toBe(prepared);
  }));
  it.each([
    {thisRepo:true,args:['--base=main']},
    {thisRepo:false,args:['--repos=web-everything/web-everything','--base=main']},
  ])('a green event retains the shortcut for a matching scope (%j)', opts => world(async ({pr,run}) => {
    expect((await run()).stderr).toContain('eligible=true');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true, opts));
    expect(next.report, next.stderr).toMatchObject({prestaged:true,enqueueOutcomes:[{num:42,outcome:'enqueued'}]});
    expect(next.calls.some(a => a.some(x => x.includes('pullRequests(')))).toBe(false);
  }, {slug:'web-everything/web-everything'}));
  it('a fix claim acquired after preparation prevents cached enqueue', () => world(async ({pr,run,coord}) => {
    expect((await run()).stderr).toContain('eligible=true');
    const now = Date.now();
    expect(reserve(join(coord, 'fix-dispatch-claims'), fixDispatchResource({repo:'we',pr:42,kind:'fixing'}),
      'fixer:fix-42', now, new Date(now).toISOString(), process.pid, 'unknown', 20,
      {who:'fix-42',ttlMinutes:20}).ok).toBe(true);
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true));
    expect(next.stderr).toContain('full fast drain');
    expect(next.report.prestaged).not.toBe(true);
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
  }, {slug:'web-everything/web-everything'}));
  it('a fix claim acquired while waiting for the enqueue lock prevents cached enqueue', () => world(async ({pr,run,coord}) => {
    expect((await run()).stderr).toContain('eligible=true');
    const lockRoot = join(coord, 'fix-dispatch-claims');
    const enqueue = vi.fn(() => ({ enqueued: true }));
    const result = await enqueuePrestage({ cache: createPrestageCache({ root: join(coord, 'drain-prestage') }), repo: 'web-everything/web-everything', num: 42,
      settings: resolvePrestageSettings({ env: {}, tool: {}, platform: {} }), recordLanded: vi.fn(), enqueue,
      readPr: async () => ({ ...pr, rowsComplete: true, rowsHead: sha, statusCheckRollup: [{name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha}] }),
      fixClaimHeld: () => prestageFixClaimHeld(42, { claimKey: 'we', readClaim: q => readLiveFixClaim({ ...q, lockRoot }) }), beforeEnqueue: vi.fn(),
      // The initial read saw no claim; the fixer takes it while the drain waits for the merge-write lock.
      withLock: fn => {
        const now = Date.now();
        expect(reserve(lockRoot, fixDispatchResource({repo:'we',pr:42,kind:'fixing'}), 'fixer:fix-42', now, new Date(now).toISOString(),
          process.pid, 'unknown', 20, {who:'fix-42',ttlMinutes:20}).ok).toBe(true);
        return { ran: true, result: fn() };
      } });
    expect(result).toEqual({ fallback: true });
    expect(enqueue).not.toHaveBeenCalled();
  }, {slug:'web-everything/web-everything'}));
  it('a green-event enqueue releases the open drain hold, like the full cascade', () => world(async ({pr,run,ledger,slug}) => {
    expect((await run()).stderr).toContain('eligible=true');
    mkdirSync(ledger, { recursive: true });
    const file = join(ledger, `${slug.replace('/', '-')}.jsonl`);
    writeFileSync(file, JSON.stringify(buildLedgerEvent({ type: EVENT_TYPES.HOLD, repo: slug, pr: 42, at: new Date().toISOString(),
      source: 'merge-ai-prs', declaredActor: 'drain', reasonCode: 'ci-red', holdSource: 'drain' })) + '\n');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true));
    expect(next.report, next.stderr).toMatchObject({prestaged:true,enqueueOutcomes:[{num:42,outcome:'enqueued'}]});
    const rows = readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
    expect(rows.filter(r => r.type === EVENT_TYPES.RELEASE)).toEqual([expect.objectContaining({ pr: 42, reasonCode: 'ci-red', holdSource: 'drain' })]);
  }));
  it('a failed explicitly selected --check is never prepared', () => world(async ({pr,run,coord}) => {
    pr.statusCheckRollup.push({name:'smoke',status:'COMPLETED',conclusion:'FAILURE',head_sha:sha});
    expect((await run(false, { args:['--check=smoke'] })).stderr).not.toContain('prepared while CI pending');
    expect(() => readdirSync(join(coord,'drain-prestage'))).toThrow();
  }));
  it('a green event re-checks the explicitly selected --check that failed after preparation', () => world(async ({pr,run}) => {
    pr.statusCheckRollup.push({name:'smoke',status:'IN_PROGRESS',conclusion:null,head_sha:sha});
    expect((await run(false, { args:['--check=smoke'] })).stderr).toContain('eligible=true');
    pr.statusCheckRollup = [{name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha},
      {name:'smoke',status:'COMPLETED',conclusion:'FAILURE',head_sha:sha}];
    const next = (await run(true, { args:['--check=smoke'] }));
    expect(next.report.prestaged, next.stderr).toBe(true);
    expect(next.report.enqueueOutcomes).toMatchObject([{num:42,outcome:'not-enqueued',reason:'required checks red'}]);
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
  }));
  it('a green event reads the selected --check past the 100-context rollup cap, as the full drain does', () => world(async ({pr,run}) => {
    const filler = Array.from({length:98}, (_, i) => ({name:`lint-${i}`,status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha}));
    const smokeRun = (id, status, conclusion) => [{check_runs:[{id,name:'smoke',head_sha:sha,status,conclusion}]}];
    pr.statusCheckRollup.push({name:'smoke',status:'IN_PROGRESS',conclusion:null,head_sha:sha});
    expect((await run(false, { args:['--check=smoke'] })).stderr).toContain('eligible=true');
    // The capped rollup still shows an older passing smoke run; the newer failing one is only in the full read.
    pr.statusCheckRollup = [{name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha},
      {__typename:'CheckRun',databaseId:1,name:'smoke',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha}, ...filler];
    pr.checkRuns = smokeRun(2, 'completed', 'failure');
    const next = (await run(true, { args:['--check=smoke'] }));
    expect(next.calls.some(a => a[0] === 'api' && a.some(x => x.includes('/check-runs?check_name=smoke')))).toBe(true);
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
  }));
  it('a green event under a different --check than preparation still checks it', () => world(async ({pr,run}) => {
    expect((await run()).stderr).toContain('eligible=true');
    pr.statusCheckRollup = [{name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha},
      {name:'smoke',status:'COMPLETED',conclusion:'FAILURE',head_sha:sha}];
    const next = (await run(true, { args:['--check=smoke'] }));
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
  }));
  it('a native changes-requested review filed after preparation falls back to the full drain', () => world(async ({pr,run}) => {
    expect((await run()).stderr).toContain('eligible=true');
    Object.assign(pr, { reviewDecision: 'CHANGES_REQUESTED' });
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true));
    expect(next.stderr).toContain('full fast drain');
    expect(next.report.prestaged).not.toBe(true);
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
  }));
  it.each([[], ['checking']])('does not admit an accepted PR without ready-to-merge (%j)', (...labels) => world(async ({pr,run}) => {
    pr.labels = [{name:'review:accepted'}, ...labels.map(name => ({name}))];
    expect((await run()).stderr).not.toContain('eligible=true');
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true));
    expect(next.stderr).toContain('full fast drain');
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
  }));
  it.each([true, false])('pending-CI manifest candidates cannot trigger head or review writes (accepted head=%s)', accepted => world(async ({pr,run,coord}) => {
    pr.body += '\n<!-- lane-manifest:begin -->\n```json\n' + JSON.stringify({ item:'xabc123', repos:[{repo:'we',ref:pr.headRefName}], blockedBy:[],stackParents:[] }) + '\n```\n<!-- lane-manifest:end -->';
    if (!accepted) pr.comments = [];
    const first = (await run(false, { rebaseDrop:true }));
    expect(first.stderr).toContain('prepared while CI pending');
    expect(first.calls.filter(a => a[0] === 'git' && ['push','commit-tree','update-index','write-tree','read-tree'].includes(a[1]))).toEqual([]);
    // CI lifecycle bookkeeping precedes preparation and still reports checking.
    expect(first.calls.filter(a => a[0] === 'pr' && ['comment','merge'].includes(a[1])
      || a[0] === 'pr' && a[1] === 'edit' && !a.includes('checking')
      || a[0] === 'label' && a.some(x => x.startsWith('review:')))).toEqual([]);
    expect(first.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
    const entries = readdirSync(join(coord,'drain-prestage')).map(file => JSON.parse(readFileSync(join(coord,'drain-prestage',file),'utf8')));
    expect(entries[0].eligible).toBe(false);
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true));
    expect(next.stderr).toContain('full fast drain');
    expect(next.report.prestaged).not.toBe(true);
  }));
  it('coupled candidates cannot consume prestaged admission', () => world(async ({pr,run,coord}) => {
    const admission = { ready:true, branchPreparationRequired:false, queueAdmission:{allowed:true} };
    expect(canConsumePrestagedAdmission({decision:'merge',hasManifest:false,coupleCarrier:{num:43}}, admission)).toBe(false);
    expect(canConsumePrestagedAdmission({decision:'merge',hasManifest:true,crossRepo:true}, admission)).toBe(false);
    expect(canConsumePrestagedAdmission({decision:'merge',hasManifest:false}, admission)).toBe(true);
    pr.body += '\n<!-- lane-manifest:begin -->\n```json\n' + JSON.stringify({ item:'xabc123', repos:[{repo:'we',ref:pr.headRefName},{repo:'fui',ref:'lane/impl'}], blockedBy:[],stackParents:[] }) + '\n```\n<!-- lane-manifest:end -->';
    (await run());
    const entries = readdirSync(join(coord,'drain-prestage')).map(file => JSON.parse(readFileSync(join(coord,'drain-prestage',file),'utf8')));
    expect(entries).toHaveLength(1);
    expect(entries[0].eligible).toBe(false);
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true));
    expect(next.stderr).toContain('full fast drain');
    expect(next.report.prestaged).not.toBe(true);
  }));
  it('branches requiring preparation retain the full cascade', () => world(async ({pr,run,coord}) => {
    expect(canConsumePrestagedAdmission({decision:'merge',hasManifest:false}, {
      ready:true, branchPreparationRequired:true, queueAdmission:{allowed:true},
    })).toBe(false);
    (await run(false, { numbering:true }));
    const entries = readdirSync(join(coord,'drain-prestage')).map(file => JSON.parse(readFileSync(join(coord,'drain-prestage',file),'utf8')));
    expect(entries).toHaveLength(1);
    expect(entries[0].eligible).toBe(false);
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true, { numbering:true }));
    expect(next.stderr).toContain('full fast drain');
    expect(next.report.prestaged).not.toBe(true);
  }));
  it('prestage refuses enqueue when the live default branch changed after preparation', () => world(async ({pr,run,coord,slug}) => {
    expect((await run()).stderr).toContain('prepared while CI pending (eligible=true)');
    const cache = createPrestageCache({ root: join(coord, 'drain-prestage') });
    expect(cache.get(slug, 42, 30)).toMatchObject({ eligible:true, baseRefName:'main' });
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = await run(true, { defaultBranch:'develop' });
    // The shortcut's guard must run before fallback listing/classification can defend admission.
    const branchAt = next.calls.findIndex(a => a[0] === 'repo' && a[1] === 'view' && a.includes('defaultBranchRef'));
    const listingAt = next.calls.findIndex(a => a.some(x => x.includes('pullRequests(')));
    expect(branchAt).toBeGreaterThan(-1);
    expect(listingAt).toBeGreaterThan(branchAt);
    expect(next.calls.slice(0, listingAt).filter(a => a[0] === 'repo' && a[1] === 'view' && a.includes('defaultBranchRef')), JSON.stringify(next.calls)).toHaveLength(1);
    expect(next.report.prestaged).not.toBe(true);
    expect(next.report.skipped).toEqual(expect.arrayContaining([expect.objectContaining({num:42,reason:'base is not develop (main)'})]));
    expect(next.calls.filter(a => a.some(x => x.includes('enqueuePullRequest')))).toHaveLength(0);
  }));
  it('prestage fails closed without enqueue when its live default-branch read fails', () => world(async ({pr,run,coord,slug}) => {
    expect((await run()).stderr).toContain('prepared while CI pending (eligible=true)');
    const cache = createPrestageCache({ root: join(coord, 'drain-prestage') });
    expect(cache.get(slug, 42, 30)).toMatchObject({ eligible:true, baseRefName:'main' });
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = await run(true, { failDefaultBranch:true });
    const branchAt = next.calls.findIndex(a => a[0] === 'repo' && a[1] === 'view' && a.includes('defaultBranchRef'));
    const listingAt = next.calls.findIndex(a => a.some(x => x.includes('pullRequests(')));
    expect(branchAt).toBeGreaterThan(-1);
    expect(listingAt).toBeGreaterThan(branchAt);
    expect(next.calls.slice(0, listingAt).filter(a => a[0] === 'repo' && a[1] === 'view' && a.includes('defaultBranchRef')), JSON.stringify(next.calls)).toHaveLength(1);
    expect(next.report.prestaged).not.toBe(true);
    expect(next.stderr).toContain('default branch unresolved live');
    expect(next.report.skipped).toEqual(expect.arrayContaining([expect.objectContaining({num:42,reason:expect.stringContaining('deferring merge/enqueue')})]));
    expect(next.calls.filter(a => a.some(x => x.includes('enqueuePullRequest')))).toHaveLength(0);
  }));
  it('prepares while pending, then a green event enqueues without listing or gate reads', () => world(async ({pr,run,coord}) => {
    const first = (await run());
    expect(first.stderr).toContain('prepared while CI pending (eligible=true)');
    expect(first.report.enqueueOutcomes ?? []).toHaveLength(0);
    expect(readdirSync(join(coord,'drain-prestage'))).toHaveLength(1);
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true));
    expect(next.report, next.stderr).toMatchObject({prestaged:true,enqueueOutcomes:[{num:42,outcome:'enqueued'}]});
    // The only list is the stacked-set read scoped to this head (`--base lane/readme`), never an open-PR listing.
    expect(next.calls.some(a => a[0] === 'pr' && a[1] === 'list' && !a.includes('--base') || a.some(x => x.includes('pullRequests(')))).toBe(false);
    expect(next.calls.some(a => a.some(x => x.includes('enqueuePullRequest')))).toBe(true);
  }));
  it.each(['off', 'shadow'])('a green-event enqueue runs the cascade pre-landing steps: stacked retarget and review-coverage notice (async drain: %s)', shadowMode => world(async ({pr,run}) => {
    expect((await run(false, { shadowMode })).stderr).toContain('eligible=true');
    // The pre-landing read is fresh: the reviewed-sha record is gone by green time, so coverage is announced.
    pr.comments = [];
    pr.stacked = [{ number: 43, baseRefName: pr.headRefName }];
    pr.statusCheckRollup[0] = {name:'test',status:'COMPLETED',conclusion:'SUCCESS',head_sha:sha};
    const next = (await run(true, { shadowMode }));
    expect(next.report, next.stderr).toMatchObject({prestaged:true,enqueueOutcomes:[{num:42,outcome:'enqueued'}]});
    const at = pred => next.calls.findIndex(pred);
    const enqueued = at(a => a.some(x => x.includes('enqueuePullRequest')));
    const listed = at(a => a[0] === 'pr' && a[1] === 'list' && a.includes('--base') && a.includes(pr.headRefName));
    const retargeted = at(a => a[0] === 'pr' && a[1] === 'edit' && a[2] === '43' && a.includes('--base') && a.includes('main'));
    const announced = at(a => a[0] === 'pr' && a[1] === 'comment' && a[2] === '42' && a.some(x => x.includes('Incomplete review')));
    expect([listed, retargeted, announced].every(i => i >= 0 && i < enqueued), JSON.stringify(next.calls)).toBe(true);
  }));
  it('a moved head falls back to a full listing', () => world(async ({pr,run}) => {
    expect((await run()).stderr).toContain('eligible=true');
    pr.headRefOid = 'b'.repeat(40);
    const next = (await run(true));
    expect(next.stderr).toContain('full fast drain');
    expect(next.calls.some(a => a[0] === 'pr' && a[1] === 'list' || a.some(x => x.includes('pullRequests(')))).toBe(true);
  }));
});


describe('full-cascade first-failure route', () => {
  const removal = () => ({ __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks', createdAt: '2026-11-01T12:00:00Z',
    beforeCommit: { oid: 'b'.repeat(40), parents: { nodes: [{ oid: 'c'.repeat(40) }, { oid: sha }] } } });
  async function routeWorld(fn) {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-29T16:00:00Z'));
    try {
      vi.stubEnv('WE_MERGE_QUEUE_SKIP_REBASE_APPROVED_HUMAN_SURFACE', 'off');
      await world(async context => {
        vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', join(context.dir, 'preferences.json'));
        await fn(context);
      });
    } finally { vi.unstubAllEnvs(); vi.useRealTimers(); }
  }
  it('cascade pass offers a first real failure and publishes it before the skip-reasons row', () => routeWorld(async ({ pr, run, dir, slug }) => {
    pr.mergeStateStatus = 'CLEAN'; pr.mqRoute = true; pr.mqTimeline = [removal()];
    pr.statusCheckRollup[0] = { name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', head_sha: sha };
    const next = await run();
    const success = 'mq-failure-recovery: #42 Real MQ failure routed for recovery';
    expect(next.stderr).toContain(success);
    expect(next.stderr.indexOf(success)).toBeLessThan(next.stderr.indexOf('merge-ai-prs · skip-reasons:'));
    const writes = readFileSync(join(dir, 'calls.jsonl.writes'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(writes).toHaveLength(2); expect(writes[0]).toMatchObject({ op: 'comment', pr: 42, body: expect.any(String) });
    expect(parseMqFailureRoute({ comment: { body: writes[0].body, author: { login: 'chalbert', ...gqlAccount('chalbert') } }, expected: { repo: slug, pr: 42, head: sha } }))
      .toMatchObject({ repo: slug, pr: 42, head: sha, stale: false, complete: true,
        failedJobs: ['unit'], testFiles: ['tests/widget.test.mjs'] });
    expect(writes[1]).toEqual({ op: 'labels', endpoint: `repos/${slug}/issues/42/labels`, payload: { labels: ['mq-failure-recovery'] } });
    expect(next.calls.filter(a => a.includes('PUT'))).toHaveLength(0);
    expect(next.calls.filter(a => a.some(x => x.includes('enqueuePullRequest')))).toHaveLength(0);
  }));
  it.each(['green-event prestage', 'admission-callback'])('%s holds keep main refresh and offer no route', mode => routeWorld(async ({ pr, run, dir }) => {
    if (mode === 'green-event prestage') expect((await run()).stderr).toContain('eligible=true');
    pr.mergeStateStatus = 'CLEAN'; pr.mqRoute = true; pr.mqTimeline = [removal()];
    pr.statusCheckRollup[0] = { name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', head_sha: sha };
    if (mode === 'admission-callback') { pr.inQueue = true; pr.loseQueueAfterAdmission = true; }
    const next = await run(mode === 'green-event prestage');
    expect(next.report.enqueueOutcomes).toMatchObject([{ kind: 'mq-same-head-failed' }]);
    expect(existsSync(join(dir, 'calls.jsonl.writes')), existsSync(join(dir, 'calls.jsonl.writes')) ? readFileSync(join(dir, 'calls.jsonl.writes'), 'utf8') : next.stderr).toBe(false);
    expect(next.stderr).not.toContain('Real MQ failure routed for recovery');
  }));
  it('fixtures without mqRoute produce no write capture', () => routeWorld(async ({ pr, run, dir }) => {
    pr.mqTimeline = [removal()]; pr.statusCheckRollup[0] = { name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', head_sha: sha };
    const next = await run(); expect(existsSync(join(dir, 'calls.jsonl.writes'))).toBe(false);
    expect(next.calls.filter(a => a.some(x => x.includes('timelineItems(')))).toHaveLength(1);
  }));
});
