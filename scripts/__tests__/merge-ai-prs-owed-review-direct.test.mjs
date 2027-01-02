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
    return { ...read, settings: { ...read.settings, mergeGate: { ...read.settings?.mergeGate, reviewAfterMerge: setting.value } } };
  } };
});
const setting = vi.hoisted(() => ({ value: 'on' }));
vi.setConfig({ testTimeout: 120_000 });

const WE = 'web-everything/web-everything';
const LABEL = 'after-merge-review:owed';
const sha = 'a'.repeat(40), implSha = 'd'.repeat(40);
const record = ({ head = sha, body = 'Update the readme.', labels = [] } = {}) => ({
  user: { type: OUR_ACCOUNTS[0].type, id: OUR_ACCOUNTS[0].id }, head: { sha: head, repo: { full_name: WE } }, base: { repo: { full_name: WE } },
  body, labels: ['ready-to-merge', ...labels].map((name) => ({ name })) });

/**
 * One pass with direct merges. `unmarkable` lists the requests whose label the repository does not keep. `later` is what
 * the request record holds once the label is written (null: the read fails). `files` is the change list git gives; null
 * makes that read fail. `couple` adds an impl half (#42) ahead of its WE carrier (#43).
 */
async function pass({ unmarkable = [], later, files, couple = false, impls = 1, sweep = null, labels = [], additions = 900, mergeEnd = 0, asked = false } = {}) {
  const written = new Set(), merged = [], edits = [];
  const ports = { ...prestagePorts, node: () => ({ status: 0, stdout: '', stderr: '' }), gh: (args, env, input) => {
    const ok = (value) => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
    const refused = { status: 1, stdout: '', stderr: 'refused' };
    const request = /^repos\/[^/]+\/[^/]+\/pulls\/(\d+)$/.exec(args[1] ?? '');
    if (args[0] === 'api' && request) {
      const num = Number(request[1]);
      const head = couple && num !== 43 ? implSha : sha;
      if (!written.has(num) || later === undefined) return ok(record({ head, labels }));
      return later === null ? refused : ok(record({ head, ...later }));
    }
    if (args[0] === 'pr' && args[1] === 'edit' && args.includes(LABEL)) {
      if (unmarkable.includes(Number(args[2]))) return refused;
      written.add(Number(args[2]));
      return ok('');
    }
    const labelRead = /\/issues\/(\d+)\/labels\?per_page=100$/.exec(args[1] ?? '');
    if (args[0] === 'api' && labelRead) return ok(written.has(Number(labelRead[1])) ? [{ name: LABEL }] : []);
    if (args[0] === 'pr' && args[1] === 'merge') { merged.push(Number(args[2])); return mergeEnd === 0 ? ok('') : { status: mergeEnd, stdout: '', stderr: 'merge call ended' }; }
    return prestagePorts.gh(args, env, input);
  }, git: (args, env, input) => (files === null && args.includes('--no-relative')
    ? { status: 128, stdout: '', stderr: 'fatal: the list was cut off' } : prestagePorts.git(args, env, input)) };
  let out;
  // A bare sweep names no label, so the harness's `--label` is taken out.
  const argvFor = (argv) => (sweep === 'bare' ? argv.filter((a) => !a.startsWith('--label=')) : argv);
  // With `asked`, a made-up merge owner command names this service, so the call is one it was asked about.
  const withOwner = (options) => (asked ? { ...options, ports: { ...ports, owner: () => ({ status: 0, stdout: 'drain\n', stderr: '' }) },
    env: { ...options.env, WE_MERGE_OWNER_COMMAND: JSON.stringify(['/invented/owner']) } } : { ...options, ports });
  await createPrestageWorld((argv, options) => runInProcess(argvFor(argv), withOwner(options)))(async ({ pr, run, dir }) => {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ mergeDelivery: { strategy: 'drain-direct' } }));
    pr.labels = ['ready-to-merge', ...labels].map((name) => ({ name }));
    pr.comments = [];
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
    const next = await run(false, { args: sweep === 'relief' ? ['--no-review-escalation'] : [] });
    out = { ...next, merged, written: [...written] };
  }, { slug: WE, overlapYield: couple });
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
  ])('does not merge when %s', async (_, later, words) => {
    refusedAgain(await pass({ later }), words);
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

describe('how a direct merge call ended', () => {
  it('with no clear answer is not a failed merge, and the call is made once', async () => {
    // Nothing is known to have landed, so the pass exits 2, which the world reports with the whole output.
    const said = await pass({ mergeEnd: 124, asked: true }).then(() => 'the pass exited 0', (error) => error.message);
    expect(said).toContain('"failed":[]');
    expect(said).toMatch(/"unanswered":\[\{"num":42,[^\]]*no clear answer/);
    expect(said).toMatch(/"kind":"merge-unanswered"/);
    expect(said.match(/no clear answer; GitHub is read again at the next pass\n/g)).toHaveLength(1);
  });

  it('with a refusal is a failed merge', async () => {
    // A pass with a failed merge and nothing landed exits 2, which the world reports with the whole output.
    await expect(pass({ mergeEnd: 1, asked: true })).rejects.toThrow('"failed":[{"num":42,');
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
});

describe('revalidateOwedReview', () => {
  const facts = { owner: 'ours', body: 'A change.', labels: [{ name: 'review:pending' }], head: sha };
  const judge = (over) => revalidateOwedReview({ headSha: sha, repo: WE, paths: ['src/css/card.css'], complete: true, read: () => facts, ...over });

  it('refuses an unknown head and a pending review, unless this pass was told to waive the pending one', () => {
    expect(judge({ headSha: null }).ok).toBe(false);
    expect(judge({}).ok).toBe(false);
    expect(judge({ allowPendingReview: true })).toEqual({ ok: true });
  });
});
