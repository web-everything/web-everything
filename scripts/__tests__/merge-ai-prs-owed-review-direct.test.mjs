// @vitest-environment node
// The whole drain pass with `mergeGate.reviewAfterMerge` on and no queue: what happens right before a direct merge.
import { describe, it, expect, vi } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prestagePorts } from './fixtures/merge-ai-prs-fake-ports.mjs';
import { runInProcess } from './fixtures/merge-ai-prs-cli-harness.mjs';
import { createPrestageWorld } from './fixtures/merge-ai-prs-prestage-world.mjs';
import { OUR_ACCOUNTS } from '../lib/github-app-identity.mjs';
import { revalidateOwedReview } from '../merge-ai-prs.mjs';

vi.mock('node:child_process', async () => (await import('./fixtures/merge-ai-prs-cli-harness.mjs')).childProcessMock);
// `on` comes only from a settings file, so the declared settings are read with that one value changed.
vi.mock('../lib/settings-files.mjs', async (original) => {
  const real = await original();
  return { ...real, readDeclaredSettingsStrict: (at) => {
    const read = real.readDeclaredSettingsStrict(at);
    return { ...read, settings: { ...read.settings, mergeGate: { ...read.settings?.mergeGate, reviewAfterMerge: setting.value,
      ...(setting.byRepo ? { reviewAfterMergeByRepo: setting.byRepo } : {}) } } };
  } };
});
// The two-repository pass has one sibling clone; the fake git answers for it.
vi.mock('../lib/sibling-clone-provision.mjs', async (original) => {
  const real = await original();
  return { ...real,
    provisionMissingSiblingClones: (o) => (setting.sibling ? { provisioned: [], failed: [] } : real.provisionMissingSiblingClones(o)),
    siblingCloneStatus: (o) => (setting.sibling ? [{ name: 'plateau-app', dir: setting.sibling, present: true, reason: null }] : real.siblingCloneStatus(o)) };
});
const setting = vi.hoisted(() => ({ value: 'on', byRepo: null, sibling: null }));
vi.setConfig({ testTimeout: 120_000 });

const WE = 'web-everything/web-everything';
const LABEL = 'after-merge-review:owed';
const sha = 'a'.repeat(40), implSha = 'd'.repeat(40);
const PLATEAU = 'plateauapp/plateau-app', otherSha = 'e'.repeat(40);
const record = ({ head = sha, body = 'Update the readme.', labels = [], repo = WE } = {}) => ({
  user: { type: OUR_ACCOUNTS[0].type, id: OUR_ACCOUNTS[0].id }, head: { sha: head, repo: { full_name: repo } }, base: { repo: { full_name: repo } },
  body, labels: ['ready-to-merge', ...labels].map((name) => ({ name })) });

/**
 * One pass with direct merges. `unmarkable` lists the requests whose label the repository does not keep. `later` is what
 * the request record holds once the label is written (null: the read fails); `laterFor` limits it to one request. The
 * record holds the labels that were written, unless `later.stripped`. `files` is the change list git gives; null makes
 * that read fail. `couple` adds an impl half (#42) ahead of its WE carrier (#43). `twoRepos` adds a second request (#52)
 * of the same size in plateau-app and sweeps both repositories.
 */
async function pass({ unmarkable = [], later, laterFor, files, couple = false, impls = 1, sweep = null, labels = [], additions = 900, accepted = false, twoRepos = false } = {}) {
  const written = new Set(), merged = [], removed = [], events = [];
  let secondFile = null;
  // Calls that name plateau-app, or its head, are answered from the second request's own file.
  const route = (port, args, env, input) => (secondFile && args.join(' ').match(new RegExp(`plateau-app|${otherSha}`))
    ? port(args, { ...env, PRESTAGE_PR: secondFile, PRESTAGE_REPO: PLATEAU }, input) : port(args, env, input));
  const ports = { ...prestagePorts, node: () => ({ status: 0, stdout: '', stderr: '' }), gh: (args, env, input) => {
    const ok = (value) => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
    const refused = { status: 1, stdout: '', stderr: 'refused' };
    const request = /^repos\/[^/]+\/[^/]+\/pulls\/(\d+)$/.exec(args[1] ?? '');
    if (args[0] === 'api' && request) {
      const num = Number(request[1]);
      const head = num === 52 ? otherSha : couple && num !== 43 ? implSha : sha;
      const repo = num === 52 ? PLATEAU : WE;
      const kept = written.has(num) ? [LABEL] : [];
      if (!written.has(num) || later === undefined || (laterFor && num !== laterFor)) return ok(record({ head, repo, labels: [...labels, ...kept] }));
      if (later === null) return refused;
      const { stripped, ...over } = later;
      return ok(record({ head, repo, ...over, labels: [...(over.labels ?? labels), ...(stripped ? [] : kept)] }));
    }
    if (args[0] === 'pr' && args[1] === 'edit' && args.includes(LABEL)) {
      const num = Number(args[2]);
      if (args.includes('--remove-label')) { removed.push(num); events.push(`unlabel ${num}`); return ok(''); }
      if (unmarkable.includes(num)) return refused;
      written.add(num);
      return ok('');
    }
    const labelRead = /\/issues\/(\d+)\/labels\?per_page=100$/.exec(args[1] ?? '');
    if (args[0] === 'api' && labelRead) return ok(written.has(Number(labelRead[1])) ? [{ name: LABEL }] : []);
    if (args[0] === 'pr' && args[1] === 'merge') { merged.push(Number(args[2])); events.push(`merge ${args[2]}`); return ok(''); }
    // The second repository has no manifest file in its tree.
    if (twoRepos && args.some((arg) => arg.includes('/contents/.lane-manifest.json'))) return { status: 0, stdout: '', stderr: '' };
    return route(prestagePorts.gh, args, env, input);
  }, git: (args, env, input) => (files === null && args.includes('--no-relative')
    ? { status: 128, stdout: '', stderr: 'fatal: the list was cut off' } : route(prestagePorts.git, args, env, input)) };
  let out;
  // A bare sweep names no label, so the harness's `--label` is taken out. Two repositories: no `--only`, both swept. The
  // fake git cannot answer the local repository's old in-tree manifest read, so that context is declared complete.
  const argvFor = (argv) => {
    const named = sweep === 'bare' ? argv.filter((a) => !a.startsWith('--label=')) : argv;
    return twoRepos ? [...named.filter((a) => !['--this-repo', '--only=42'].includes(a)), `--repos=${WE},${PLATEAU}`, '--assume-complete-context'] : named;
  };
  await createPrestageWorld((argv, options) => runInProcess(argvFor(argv), { ...options, ports }))(async ({ pr, run, dir }) => {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ mergeDelivery: { strategy: 'drain-direct' } }));
    pr.labels = ['ready-to-merge', ...labels, ...(accepted ? ['review:accepted', LABEL] : [])].map((name) => ({ name }));
    if (!accepted) pr.comments = [];
    pr.mergeStateStatus = 'CLEAN';
    pr.files[0].additions = additions;
    if (files) pr.files = files.map((path) => ({ path, additions }));
    pr.statusCheckRollup[0] = { name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', head_sha: sha };
    if (couple) {
      const carrier = { ...structuredClone(pr), number: 43, id: 'PR_CARRIER', headRefName: 'lane/carrier' };
      carrier.body += '\n<!-- lane-manifest:begin -->\n```json\n' + JSON.stringify({ item: 'xabc123',
        repos: [{ repo: 'we', ref: 'lane/carrier' }, { repo: 'fui', ref: 'lane/readme' }, ...(impls === 2 ? [{ repo: 'plateau', ref: 'lane/second' }] : [])],
        blockedBy: [], stackParents: [] }) + '\n```\n<!-- lane-manifest:end -->';
      pr.headRefOid = implSha;
      pr.commits = [{ ...pr.commits[0], oid: implSha }];
      pr.statusCheckRollup[0] = { ...pr.statusCheckRollup[0], head_sha: implSha };
      const second = { ...structuredClone(pr), number: 44, id: 'PR_SECOND', headRefName: 'lane/second' };
      pr.peers = impls === 2 ? [second, carrier] : [carrier];
    }
    if (twoRepos) {
      secondFile = join(dir, 'second-pr.json');
      setting.sibling = join(dir, '..', 'plateau-app');
      const second = { ...structuredClone(pr), number: 52, id: 'PR_PLATEAU', headRefName: 'lane/plateau', headRefOid: otherSha };
      second.commits = [{ ...second.commits[0], oid: otherSha }];
      second.statusCheckRollup[0] = { ...second.statusCheckRollup[0], head_sha: otherSha };
      writeFileSync(secondFile, JSON.stringify(second));
    }
    const next = await run(false, { args: sweep === 'relief' ? ['--no-review-escalation'] : [] });
    out = { ...next, merged, removed, events, written: [...written] };
  }, { slug: WE, overlapYield: couple });
  setting.sibling = null;
  return out;
}

const refusedAgain = (out, words) => {
  expect(out.written, out.stderr).toEqual([42]);
  expect(out.merged, out.stderr).toEqual([]);
  expect(out.report.enqueueOutcomes).toMatchObject([{ num: 42, outcome: 'not-enqueued', kind: 'owed-review-recheck' }]);
  expect(out.stderr).toContain(words);
};

describe('a direct merge of a request that owes its review', () => {
  it('merges when the request still reads the same right before it', async () => {
    const out = await pass();
    expect(out.merged, out.stderr).toEqual([42]);
  });

  it.each([
    ['the request now says it could let somebody in', { body: 'could-let-somebody-in: yes' }, 'no longer kind A'],
    ['a review labelled it meanwhile', { labels: ['could-let-somebody-in'] }, 'no longer kind A'],
    ['it was sent back', { labels: ['review:changes'] }, 'the label review:changes'],
    ['a person is asked for', { labels: ['review:human'] }, 'the label review:human'],
    ['its head changed', { head: 'c'.repeat(40) }, 'the head changed'],
    ['it cannot be read', null, 'could not be read again'],
    ['the label was taken off between the two reads', { stripped: true }, `the label ${LABEL} is not on the request`],
  ])('does not merge when %s', async (_, later, words) => {
    refusedAgain(await pass({ later }), words);
  });

  it('takes a label left on an accepted request off before it merges it', async () => {
    const out = await pass({ accepted: true });
    expect(out.events, out.stderr).toEqual(['unlabel 42', 'merge 42']);
  });

  it('leaves the label on a request that owes its review', async () => {
    const out = await pass();
    expect(out.removed, out.stderr).toEqual([]);
  });

  // Each repository is judged with its own value: plateau-app is on, web-everything is on the general report.
  it('merges the large request of the repository that is on, and not the other one', async () => {
    Object.assign(setting, { value: 'report', byRepo: { 'plateau-app': 'on' } });
    try {
      const out = await pass({ twoRepos: true, additions: 500 });
      expect([out.merged, out.written], out.stderr).toEqual([[52], [52]]);
      expect(out.stderr).toContain('change-kind (report): #42 kind A');
      expect(out.stderr).toContain('change-kind (on): #52 kind A');
    } finally { Object.assign(setting, { value: 'on', byRepo: null }); }
  });

  // A pass without escalation holds and judges only the requests of a repository that is on.
  it('in a bare sweep of two repositories labels only the request of the repository that is on', async () => {
    Object.assign(setting, { value: 'report', byRepo: { 'plateau-app': 'on' } });
    try {
      const out = await pass({ twoRepos: true, additions: 500, sweep: 'bare' });
      expect(out.written, out.stderr).toEqual([52]);
      expect(out.stderr).not.toContain('#42 kind');
    } finally { Object.assign(setting, { value: 'on', byRepo: null }); }
  });

  it('does not merge when the label cannot be set and read back', async () => {
    const out = await pass({ unmarkable: [42] });
    expect(out.merged, out.stderr).toEqual([]);
    expect(out.report.enqueueOutcomes).toMatchObject([{ num: 42, outcome: 'not-enqueued', kind: 'review-owed-label' }]);
  });

  it('a plain impl half and its carrier both merge', async () => {
    const out = await pass({ couple: true });
    expect(out.merged, out.stderr).toEqual([42, 43]);
  });

  it.each([[[43]], [[42]]])('two requests held together are both held when the label fails on #%s', async (unmarkable) => {
    const out = await pass({ couple: true, unmarkable });
    expect(out.merged, out.stderr).toEqual([]);
    expect(out.stderr).toContain(`held: the label ${LABEL} could not be set and read back`);
  });

  it('a sensitive file in the real change list is kind B: not merged, no label', async () => {
    const out = await pass({ files: ['README.md', 'package.json', 'docs/notes.md'] });
    expect(out.stderr).toContain('kind B — keys and secrets: package.json');
    expect([out.merged, out.written], out.stderr).toEqual([[], []]);
  });

  it('a change list that cannot be read is kind B: not merged, no label', async () => {
    const out = await pass({ files: null });
    expect(out.stderr).toContain('kind B — file list missing or cut off');
    expect([out.merged, out.written], out.stderr).toEqual([[], []]);
  });
});

describe.each([['a bare sweep', 'bare'], ['a pass-wide relief from the escalation', 'relief']])('%s', (_, sweep) => {
  it('labels a plain large change before it merges it', async () => {
    const out = await pass({ sweep });
    expect([out.written, out.merged], out.stderr).toEqual([[42], [42]]);
    expect(out.stderr).toContain('change-kind (on): #42 kind A');
  });

  it('does not merge one that could let somebody in without its review', async () => {
    const out = await pass({ sweep, labels: ['could-let-somebody-in'] });
    expect([out.written, out.merged], out.stderr).toEqual([[], []]);
    expect(out.stderr).toContain('#42 no merge without its review');
  });

  it('does not merge one whose change list cannot be read', async () => {
    const out = await pass({ sweep, files: null });
    expect([out.written, out.merged], out.stderr).toEqual([[], []]);
    expect(out.stderr).toContain('#42 no merge without its review');
  });

  it('with the setting off merges it as before and says nothing about kinds', async () => {
    setting.value = 'off';
    try {
      const out = await pass({ sweep, labels: ['could-let-somebody-in'] });
      expect([out.written, out.merged], out.stderr).toEqual([[], [42]]);
      expect(out.stderr).not.toMatch(/change-kind|without its review|review owed|net-diff/);
    } finally { setting.value = 'on'; }
  });
});

describe('a carrier with two impl halves', () => {
  it('merges all three when every label is kept', async () => {
    const out = await pass({ couple: true, impls: 2 });
    expect([...out.merged].sort(), out.stderr).toEqual([42, 43, 44]);
  });

  it.each([42, 43, 44])('merges none when the label fails on #%s', async (num) => {
    const out = await pass({ couple: true, impls: 2, unmarkable: [num] });
    expect(out.merged, out.stderr).toEqual([]);
  });

  it.each([42, 43, 44])('merges none when the last look refuses #%s', async (num) => {
    const out = await pass({ couple: true, impls: 2, laterFor: num, later: { labels: ['review:human'] } });
    expect(out.merged, out.stderr).toEqual([]);
    expect(out.stderr).toContain('the label review:human was found');
  });
});

describe('revalidateOwedReview', () => {
  const facts = { owner: 'ours', body: 'A change.', labels: [{ name: 'review:pending' }, { name: LABEL }], head: sha };
  const judge = (over) => revalidateOwedReview({ headSha: sha, repo: WE, paths: ['src/css/card.css'], complete: true, read: () => facts, ...over });

  it('refuses an unknown head and a pending review, unless this pass was told to waive the pending one', () => {
    expect(judge({ headSha: null }).ok).toBe(false);
    expect(judge({}).ok).toBe(false);
    expect(judge({ allowPendingReview: true })).toEqual({ ok: true });
  });
});
