// @vitest-environment node
// The whole drain pass with `mergeGate.reviewAfterMerge` on: the owed review is on the request before it is queued.
import { describe, it, expect, vi } from 'vitest';
import { prestagePorts } from './fixtures/merge-ai-prs-fake-ports.mjs';
import { runInProcess } from './fixtures/merge-ai-prs-cli-harness.mjs';
import { createPrestageWorld } from './fixtures/merge-ai-prs-prestage-world.mjs';
import { OUR_ACCOUNTS } from '../lib/github-app-identity.mjs';

vi.mock('node:child_process', async () => (await import('./fixtures/merge-ai-prs-cli-harness.mjs')).childProcessMock);
// `on` comes only from a settings file, so the declared settings are read with that one value changed.
vi.mock('../lib/settings-files.mjs', async (original) => {
  const real = await original();
  return { ...real, readDeclaredSettingsStrict: (at) => {
    const read = real.readDeclaredSettingsStrict(at);
    return { ...read, settings: { ...read.settings, mergeGate: { ...read.settings?.mergeGate, reviewAfterMerge: 'on' } } };
  } };
});
vi.setConfig({ testTimeout: 120_000 });

const WE = 'web-everything/web-everything';
const LABEL = 'after-merge-review:owed';
const sha = 'a'.repeat(40);

/** One pass over one unreviewed, large, plain change. `write` says whether the repository keeps the label. */
async function pass({ write = true, labels = [] } = {}) {
  const written = [], order = [];
  const ports = { ...prestagePorts, gh: (args, env, input) => {
    if (args.some((a) => a.includes('enqueuePullRequest'))) order.push('queue');
    const ok = (value) => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
    if (args[0] === 'api' && args[1] === `repos/${WE}/pulls/42`) {
      return ok({ user: { type: OUR_ACCOUNTS[0].type, id: OUR_ACCOUNTS[0].id }, head: { repo: { full_name: WE } }, base: { repo: { full_name: WE } },
        body: 'Update the readme.', labels: ['ready-to-merge', ...labels].map((name) => ({ name })) });
    }
    if (args[0] === 'pr' && args[1] === 'edit' && args.includes(LABEL)) {
      written.push(args);
      order.push('label');
      return write ? ok('') : { status: 1, stdout: '', stderr: 'refused' };
    }
    if (args[0] === 'api' && args[1] === `repos/${WE}/issues/42/labels?per_page=100`) return ok(write && written.length ? [{ name: LABEL }] : []);
    return prestagePorts.gh(args, env, input);
  } };
  let out;
  await createPrestageWorld((argv, options) => runInProcess(argv, { ...options, ports }))(async ({ pr, run }) => {
    pr.labels = ['ready-to-merge', ...labels].map((name) => ({ name }));
    pr.comments = [];
    pr.files[0].additions = 900;
    pr.statusCheckRollup[0] = { name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', head_sha: sha };
    const next = await run();
    out = { ...next, written, order };
  }, { slug: WE });
  return out;
}

describe('the drain and the owed review', () => {
  it('labels the request, then queues it', async () => {
    const out = await pass();
    expect(out.stderr).toContain('change-kind (on): #42 kind A');
    expect(out.order, out.stderr).toEqual(['label', 'queue']);
    expect(out.written).toHaveLength(1);
    expect(out.stderr).toContain('review owed after the merge');
  });

  it('holds the request with its own reason when the label cannot be set', async () => {
    const out = await pass({ write: false });
    expect(out.order, out.stderr).toEqual(['label']);
    expect(out.report.enqueueOutcomes).toMatchObject([{ num: 42, outcome: 'not-enqueued', kind: 'review-owed-label' }]);
    expect(out.stderr).toContain(`held: the label ${LABEL} could not be set and read back`);
    expect(out.report.failed ?? []).toEqual([]);
  });

  it('a request a review labelled could-let-somebody-in is not queued', async () => {
    const out = await pass({ labels: ['could-let-somebody-in'] });
    expect(out.stderr).toContain('kind B');
    expect(out.order, out.stderr).toEqual([]);
    expect(out.written).toHaveLength(0);
  });
});
