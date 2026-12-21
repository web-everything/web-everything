// @vitest-environment node
/**
 * @file scripts/operations/__tests__/card-batch-extract.test.mjs
 * @description Card-batch extraction (#4703, xuz8m83) against a real bare origin and real git commits. Only GitHub
 * and the run.mjs operations are a recording double.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { withNarrowClone } from './helpers/real-repo.mjs';
import { acquireLease, admitCard } from '../card-batch-io.mjs';
import { atomicRecord } from '../card-batch-io.mjs';
import { HOLD_LABEL } from '../card-batch-seal-io.mjs';
import { planSeal } from '../card-batch-seal.mjs';
import { raisedByFile, raisedByMemberId, validateRaisedBy } from '../../lib/raised-by.mjs';
import { attributeFindings, extractCard, findBatchState, isCardBatchRef, pushArgs } from '../card-batch-extract.mjs';

const CARDS = [['5201', 'one'], ['5202', 'two'], ['5203', 'three']];
const members = CARDS.map(([id]) => ({ cardId: id, cardPath: `backlog/${id}-card.md` }));
const finding = (file, over = {}) => ({ file, line: 3, summary: 'bad card', ...over });

describe('attributeFindings', () => {
  it('names the one card all findings cite', () => {
    const result = attributeFindings({ findings: [finding('backlog/5202-card.md'), finding('./backlog/5202-card.md', { line: 9 })], members });
    expect(result.action).toBe('extract');
    expect(result.member.cardId).toBe('5202');
    expect(result.survivors.map(member => member.cardId)).toEqual(['5201', '5203']);
  });
  it.each([
    ['no file', [{ summary: 'vague' }]],
    ['a non-card file', [finding('scripts/gate.mjs')]],
    ['a card outside the batch', [finding('backlog/9999-card.md')]],
    ['two card files', [finding('backlog/5201-card.md'), finding('backlog/5203-card.md')]],
    ['one card and a gate file', [finding('backlog/5201-card.md'), finding('scripts/gate.mjs')]],
    ['one card and a file-less finding', [finding('backlog/5201-card.md'), { summary: 'vague' }]],
    ['no findings', []],
  ])('holds for %s', (_name, findings) => {
    expect(attributeFindings({ findings, members }).action).toBe('hold');
  });
  it('recognises only lane/card-batch-* heads', () => {
    expect(isCardBatchRef('lane/card-batch-prevention-1')).toBe(true);
    expect(isCardBatchRef('lane/card-extract-1-abc')).toBe(false);
  });
});

describe('pushArgs', () => {
  // Git runs through execFileSync, not the gh/run.mjs recording double, so the push argv is pinned here directly.
  it('is a plain create of a fresh ref: no force flag, no leased force, no `+` refspec', () => {
    const argv = pushArgs('/some/remote', { sha: 'a'.repeat(40), ref: 'lane/card-extract-1-abc1234' });
    expect(argv).toEqual(['push', '/some/remote', `${'a'.repeat(40)}:refs/heads/lane/card-extract-1-abc1234`]);
    expect(argv.some(arg => /^--?(f|force|force-with-lease|force-if-includes)\b/.test(arg) || arg.startsWith('+'))).toBe(false);
    expect(argv.every(arg => !arg.includes(':+'))).toBe(true);
  });
});

/** Admit three cards and mark the batch sealed with PR 50, as the seal job leaves it. */
async function sealedBatch(ctx, stateDir, options = {}) {
  const baseSha = ctx.git(['rev-parse', 'HEAD']).trim();
  mkdirSync(join(ctx.clone, 'backlog'), { recursive: true });
  let admitted;
  for (const [id, body] of CARDS) {
    writeFileSync(join(ctx.clone, `backlog/${id}-card.md`), `# Card ${id}\n\n${body}\n`);
    admitted = await admitCard({ laneDir: ctx.clone, baseSha, kind: 'prevention', cardId: id, idemKey: `k${id}`,
      cardPath: `backlog/${id}-card.md`, source: { repo: 'org/repo', pr: Number(id) } }, { stateDir, ...options });
  }
  const statePath = join(stateDir, 'org-repo-prevention.json');
  atomicRecord(statePath, { ...admitted.state, kind: 'prevention', repo: 'org/repo', pr: 50, sealedAt: '2026-10-07T00:00:00.000Z',
    verificationMarker: { sha: admitted.state.headSha, status: 'green' }, seal: { step: 'label-on-green', reason: 'count' } });
  return { baseSha, statePath, state: admitted.state };
}

/** Recording double for gh and the run.mjs operations. */
function doubles({ existing = {} } = {}) {
  const calls = [];
  let nextPr = 101;
  const prs = { ...existing };
  const postedBodies = [];
  const exec = (cmd, args) => {
    calls.push([cmd, ...args]);
    // The body file is removed when the run ends, so read what was posted at call time.
    if (cmd === 'node' && args[0].endsWith('reconcile-finding.mjs')) {
      postedBodies.push(readFileSync(args.find(arg => arg.startsWith('--body-file=')).slice(12), 'utf8'));
    }
    if (cmd === 'node' && args[0].endsWith('open-pr') === false && args[1] === 'open-pr') {
      const ref = args.find(arg => arg.startsWith('--ref=')).slice(6);
      prs[ref] ??= nextPr++;
      return JSON.stringify({ findings: { submit: { effects: [{ result: { outcome: 'opened', pr: prs[ref] } }] } } });
    }
    return '';
  };
  const gh = args => {
    calls.push(['gh', ...args]);
    if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify(prs[args[args.indexOf('--head') + 1]] ? [{ number: prs[args[args.indexOf('--head') + 1]] }] : []);
    return '';
  };
  return { calls, exec, gh, prs, postedBodies };
}

const lsRemote = (ctx, ref) => ctx.git(['ls-remote', '--refs', 'origin', ref]).trim().split(/\s+/)[0];

/** Validate the actual rebuilt tree rather than the filer's unchanged working copy. */
function validateRaisedByTree(ctx, sha) {
  const root = mkdtempSync(join(tmpdir(), 'extract-tree-'));
  try {
    const paths = ctx.git(['ls-tree', '-r', '--name-only', sha, '--', 'backlog']).trim().split('\n').filter(Boolean);
    for (const path of paths) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), ctx.git(['show', `${sha}:${path}`]));
    }
    return validateRaisedBy(root);
  } finally { rmSync(root, { recursive: true, force: true }); }
}

describe('extractCard (real git)', () => {
  it.each([
    ['parent', '6636', 'fresh'], ['sidecar', '6636', 'fresh'],
    ['parent', 'xabc123', 'fresh'], ['sidecar', 'xabc123', 'fresh'],
    ['parent', '6636', 'planned'], ['sidecar', 'xabc123', 'planned'],
    ['parent', 'xabc123', 'pushed'], ['sidecar', '6636', 'pushed'],
    ['unrelated', '6636', 'fresh'], ['unrelated', 'xabc123', 'fresh'],
  ])('keeps dependencies together when extracting %s with raises under %s (%s)', async (target, raiseParent, stage) => {
    await withNarrowClone(async ctx => {
      const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
      try {
        const baseSha = ctx.git(['rev-parse', 'HEAD']).trim();
        const parentPath = 'backlog/6636-card.md';
        mkdirSync(join(ctx.clone, 'backlog'), { recursive: true });
        writeFileSync(join(ctx.clone, parentPath), '---\nbornAs: xabc123\n---\n# Card 6636\n');
        let admitted = await admitCard({ laneDir: ctx.clone, baseSha, kind: 'prevention', cardId: '6636', idemKey: 'parent',
          cardPath: parentPath, source: { repo: 'org/repo', pr: 77 } }, { stateDir });
        expect(admitted.action).toBe('admit');
        const raises = [77, 78].map(pr => raisedByFile(raiseParent,
          `- Also raised by org/repo#${pr} (finding 1: \`we:scripts/example.mjs:1\` — Correct the guard) · key \`approval-prevention-key:org/repo#${pr}(at)abc\``));
        for (const raise of raises) {
          mkdirSync(join(ctx.clone, `backlog/raised-by/${raiseParent}`), { recursive: true });
          writeFileSync(join(ctx.clone, raise.path), raise.content);
          admitted = await admitCard({ laneDir: ctx.clone, baseSha, kind: 'prevention',
            cardId: raisedByMemberId(raise.path), idemKey: raise.path, cardPath: raise.path,
            source: { repo: 'org/repo', pr: 77 } }, { stateDir });
          expect(admitted.action).toBe('admit');
        }
        expect(validateRaisedBy(ctx.clone)).toEqual([]);
        if (target === 'unrelated') {
          writeFileSync(join(ctx.clone, 'backlog/5201-card.md'), '# Unrelated card\n');
          admitted = await admitCard({ laneDir: ctx.clone, baseSha, kind: 'prevention', cardId: '5201', idemKey: 'unrelated',
            cardPath: 'backlog/5201-card.md', source: { repo: 'org/repo', pr: 77 } }, { stateDir });
          expect(admitted.action).toBe('admit');
        }
        atomicRecord(join(stateDir, 'org-repo-prevention.json'), { ...admitted.state, kind: 'prevention', repo: 'org/repo',
          pr: 50, sealedAt: '2026-10-07T00:00:00.000Z', verificationMarker: { sha: admitted.state.headSha, status: 'green' },
          seal: { step: 'label-on-green', reason: 'count' } });
        if (stage !== 'fresh') {
          // Model a pre-upgrade journal whose one-file split was accepted by the old planner. Its target stays pinned
          // even if this retry cites an unrelated path. `pushed` resumes used to skip attribution entirely.
          const selectedId = target === 'parent' ? '6636' : raisedByMemberId(raises[0].path);
          mkdirSync(join(stateDir, 'extractions'), { recursive: true });
          atomicRecord(join(stateDir, 'extractions/org-repo-50.json'), {
            pr: 50, repo: 'org/repo', kind: 'prevention', batchRef: admitted.state.batchRef,
            plan: { baseSha, standalone: { member: selectedId, ref: 'lane/legacy-extract', sha: admitted.state.headSha }, remainder: null },
            ...(stage === 'pushed' ? { pushed: true } : {}),
          });
        }
        const refsBefore = ctx.git(['ls-remote', '--refs', 'origin']);
        const d = doubles();
        const citedPath = stage !== 'fresh' ? 'scripts/unrelated.mjs'
          : target === 'unrelated' ? 'backlog/5201-card.md' : target === 'parent' ? parentPath : raises[0].path;
        const input = { pr: 50, findings: [finding(citedPath)], laneDir: ctx.clone };
        const result = await extractCard(input, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh });
        if (target === 'unrelated') {
          expect(result.action).toBe('extracted');
          ctx.git(['fetch', '--quiet', 'origin', '+refs/heads/*:refs/remotes/inspect/*']);
          expect(validateRaisedByTree(ctx, result.journal.plan.standalone.sha)).toEqual([]);
          expect(validateRaisedByTree(ctx, result.journal.plan.remainder.sha)).toEqual([]);
          const remainder = JSON.parse(readFileSync(result.journal.remainderState, 'utf8'));
          expect(remainder.members.map(member => member.cardId)).toEqual(['6636', ...raises.map(raise => raisedByMemberId(raise.path))]);
          return;
        }
        expect(result.action).toBe('hold');
        expect(result.reason).toMatch(/raised-by.*parent/);
        expect(ctx.git(['ls-remote', '--refs', 'origin'])).toBe(refsBefore);
        expect(d.calls.some(call => call[2] === 'close' || call[2] === 'open-pr')).toBe(false);
        expect(d.calls.some(call => call.includes('review:human'))).toBe(true);
        expect(findBatchState({ stateDir, pr: 50 }).state.headSha).toBe(admitted.state.headSha);
        const callsBeforeRetry = d.calls.length;
        expect((await extractCard(input, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh })).action).toBe('hold');
        expect(d.calls).toHaveLength(callsBeforeRetry);
      } finally { rmSync(stateDir, { recursive: true, force: true }); }
    });
  }, 30000);

  it('holds a pushed plan whose pinned member disappeared instead of checking a different extraction', async () => {
    await withNarrowClone(async ctx => {
      const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
      try {
        const { baseSha, state } = await sealedBatch(ctx, stateDir);
        mkdirSync(join(stateDir, 'extractions'), { recursive: true });
        atomicRecord(join(stateDir, 'extractions/org-repo-50.json'), {
          pr: 50, repo: 'org/repo', kind: 'prevention', batchRef: state.batchRef, pushed: true,
          plan: { baseSha, standalone: { member: '9999', ref: 'lane/legacy-extract', sha: state.headSha }, remainder: null },
        });
        const d = doubles();
        const refsBefore = ctx.git(['ls-remote', '--refs', 'origin']);
        const result = await extractCard({ pr: 50, findings: [finding('backlog/5202-card.md')], laneDir: ctx.clone },
          { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh });
        expect(result).toEqual({ action: 'hold', reason: 'the planned extraction member no longer belongs to this batch' });
        expect(ctx.git(['ls-remote', '--refs', 'origin'])).toBe(refsBefore);
        expect(d.calls.some(call => call[2] === 'close' || call[2] === 'open-pr')).toBe(false);
        expect(d.calls.some(call => call.includes('review:human'))).toBe(true);
      } finally { rmSync(stateDir, { recursive: true, force: true }); }
    });
  }, 30000);

  it('extracts a raised-by sidecar to a colon-free, valid standalone git ref', async () => {
    await withNarrowClone(async ctx => {
      const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
      try {
        const raise = raisedByFile('6636', '- Also raised by org/repo#5885 (finding 1: `we:scripts/example.mjs:1` — Correct the guard)');
        const cardPath = raise.path;
        const cardId = raisedByMemberId(cardPath);
        const suffix = cardId.slice('raised-by:6636:'.length);
        ctx.seedOriginBranch('main', { 'backlog/6636-card.md': '# Existing parent\n' });
        ctx.git(['fetch', '--quiet', 'origin', 'main']);
        const baseSha = ctx.git(['rev-parse', 'FETCH_HEAD']).trim();
        mkdirSync(join(ctx.clone, 'backlog/raised-by/6636'), { recursive: true });
        writeFileSync(join(ctx.clone, cardPath), raise.content);
        const admitted = await admitCard({ laneDir: ctx.clone, baseSha, kind: 'prevention', cardId, idemKey: cardId,
          cardPath, source: { repo: 'org/repo', pr: 5885 } }, { stateDir });
        atomicRecord(join(stateDir, 'org-repo-prevention.json'), { ...admitted.state, kind: 'prevention', repo: 'org/repo',
          pr: 50, sealedAt: '2026-10-07T00:00:00.000Z', verificationMarker: { sha: admitted.state.headSha, status: 'green' },
          seal: { step: 'label-on-green', reason: 'count' } });
        const d = doubles();
        const result = await extractCard({ pr: 50, findings: [finding(cardPath)], laneDir: ctx.clone },
          { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh });
        expect(result.action).toBe('extracted');
        const { ref } = result.journal.plan.standalone;
        expect(ref).not.toContain(':');
        expect(ctx.git(['check-ref-format', `refs/heads/${ref}`]).trim()).toBe('');
        expect(ref).toBe(`lane/card-extract-raised-by-6636-${suffix}-${admitted.state.members[0].commitSha.slice(0, 7)}`);
        ctx.git(['fetch', '--quiet', 'origin', '+refs/heads/*:refs/remotes/inspect/*']);
        expect(validateRaisedByTree(ctx, result.journal.plan.standalone.sha)).toEqual([]);
      } finally { rmSync(stateDir, { recursive: true, force: true }); }
    });
  }, 30000);

  it('splits a 3-card batch around the middle card, with no force and nothing carried over', async () => {
    await withNarrowClone(async ctx => {
      const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
      try {
        const { baseSha, state } = await sealedBatch(ctx, stateDir);
        const { calls, exec, gh } = doubles();
        const findings = [finding('backlog/5202-card.md')];
        const result = await extractCard({ pr: 50, findings, laneDir: ctx.clone }, { stateDir, exec, gh, auditCardHead: () => ({ ok: true }) });
        expect(result.action).toBe('extracted');
        const { journal } = result;
        ctx.git(['fetch', '--quiet', 'origin', '+refs/heads/*:refs/remotes/inspect/*']);
        // Standalone ref: exactly the middle card commit on top of main.
        const standalone = journal.plan.standalone;
        expect(lsRemote(ctx, standalone.ref)).toBe(standalone.sha);
        expect(ctx.git(['rev-list', '--reverse', `${baseSha}..${standalone.sha}`]).trim().split('\n')).toEqual([standalone.sha]);
        expect(ctx.git(['diff-tree', '--no-commit-id', '--name-status', '-r', standalone.sha]).trim()).toBe('A\tbacklog/5202-card.md');
        // Remainder ref: the other two commits, byte-identical card files.
        const remainder = journal.plan.remainder;
        expect(lsRemote(ctx, remainder.ref)).toBe(remainder.sha);
        expect(ctx.git(['rev-list', '--reverse', `${baseSha}..${remainder.sha}`]).trim().split('\n')).toHaveLength(2);
        for (const id of ['5201', '5203']) {
          expect(ctx.git(['rev-parse', `${remainder.sha}:backlog/${id}-card.md`]).trim())
            .toBe(ctx.git(['rev-parse', `${state.headSha}:backlog/${id}-card.md`]).trim());
        }
        expect(ctx.git(['ls-tree', '-r', '--name-only', remainder.sha, '--', 'backlog/5202-card.md']).trim()).toBe('');
        // Manifests.
        expect(journal.standaloneManifest).toMatchObject({ pr: 101, members: ['5202'] });
        const manifest = JSON.parse(readFileSync(journal.remainderState, 'utf8'));
        expect(manifest.members.map(member => member.cardId)).toEqual(['5201', '5203']);
        expect(manifest.members.map(member => member.commitSha)).toEqual(
          ctx.git(['rev-list', '--reverse', `${baseSha}..${remainder.sha}`]).trim().split('\n'));
        expect(manifest).toMatchObject({ batchRef: remainder.ref, pr: 102, headSha: remainder.sha });
        // No approval or verify carried over; the seal job must re-verify.
        expect(manifest.verificationMarker).toBeUndefined();
        expect(manifest.seal.step).toBeUndefined();
        // The remainder is held off main by the hold label, and the seal job's first remaining step is a fresh verify.
        expect(manifest.holdApplied).toBe(true);
        expect(calls.filter(call => call[0] === 'gh' && call[1] === 'pr' && call[2] === 'edit' && call.includes('--add-label')))
          .toEqual([['gh', 'pr', 'edit', '102', '--repo', 'org/repo', '--add-label', HOLD_LABEL]]);
        expect(planSeal({ state: manifest }).steps[0]).toBe('verify');
        expect(JSON.stringify(calls)).not.toMatch(/review:accepted|ready-to-merge|--requireVerified/);
        // Old PR closed with pointers to both new PRs; findings posted on the standalone PR; no force anywhere.
        const close = calls.find(call => call[1] === 'pr' && call[2] === 'close');
        expect(close).toContain('50');
        expect(close.join(' ')).toMatch(/#101[\s\S]*#102/);
        const labelling = calls.find(call => call[0] === 'node' && call[1].endsWith('reconcile-finding.mjs'));
        expect(labelling[2]).toBe('101');
        expect(calls.flat().join(' ')).not.toMatch(/--force|\+refs|-f\b/);
        // The old batch ref is untouched.
        expect(lsRemote(ctx, state.batchRef)).toBe(state.headSha);
      } finally { rmSync(stateDir, { recursive: true, force: true }); }
    });
  }, 30000);

  it('a rerun after a crash opens no duplicate PR and reproduces identical refs', async () => {
    await withNarrowClone(async ctx => {
      const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
      try {
        await sealedBatch(ctx, stateDir);
        const d = doubles();
        const input = { pr: 50, findings: [finding('backlog/5202-card.md')], laneDir: ctx.clone };
        await expect(extractCard(input, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh, crashAt: 'standalone-open' })).rejects.toThrow('crash');
        const opensAfterCrash = d.calls.filter(call => call[2] === 'open-pr').length;
        expect(opensAfterCrash).toBe(1);
        const result = await extractCard(input, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh });
        expect(result.action).toBe('extracted');
        // Exactly one open-pr per new head across both runs; the closed PR is closed once.
        expect(d.calls.filter(call => call[2] === 'open-pr')).toHaveLength(2);
        expect(d.calls.filter(call => call[2] === 'close')).toHaveLength(1);
        // A third run is a no-op.
        const before = d.calls.length;
        expect((await extractCard(input, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh })).action).toBe('extracted');
        expect(d.calls).toHaveLength(before);
        // A crash before the push rebuilds the same shas (repeatable commits), still no duplicate.
        expect(lsRemote(ctx, result.journal.plan.standalone.ref)).toBe(result.journal.plan.standalone.sha);
      } finally { rmSync(stateDir, { recursive: true, force: true }); }
    });
  }, 30000);

  it('a crash between planning and pushing is repeatable', async () => {
    await withNarrowClone(async ctx => {
      const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
      try {
        await sealedBatch(ctx, stateDir);
        const d = doubles();
        const input = { pr: 50, findings: [finding('backlog/5202-card.md')], laneDir: ctx.clone };
        await expect(extractCard(input, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh, crashAt: 'planned' })).rejects.toThrow('crash');
        const planned = JSON.parse(readFileSync(join(stateDir, 'extractions/org-repo-50.json'), 'utf8')).plan;
        const result = await extractCard(input, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh });
        expect(result.journal.plan.standalone.sha).toBe(planned.standalone.sha);
        expect(result.journal.plan.remainder.sha).toBe(planned.remainder.sha);
      } finally { rmSync(stateDir, { recursive: true, force: true }); }
    });
  }, 30000);

  it('resumes after a crash between the two pushes even though main advanced, keeping the planned shas', async () => {
    await withNarrowClone(async ctx => {
      const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
      try {
        const { baseSha } = await sealedBatch(ctx, stateDir);
        const d = doubles();
        const input = { pr: 50, findings: [finding('backlog/5202-card.md')], laneDir: ctx.clone };
        await expect(extractCard(input, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh, crashAt: 'push-0' })).rejects.toThrow('crash');
        const planned = JSON.parse(readFileSync(join(stateDir, 'extractions/org-repo-50.json'), 'utf8')).plan;
        // The standalone ref is on the remote; the remainder ref and journal.pushed are not.
        expect(lsRemote(ctx, planned.standalone.ref)).toBe(planned.standalone.sha);
        expect(lsRemote(ctx, planned.remainder.ref)).toBe('');
        // main moves on before the retry.
        ctx.seedOriginBranch('main', { 'unrelated.md': 'main moved\n' }, 'main');
        expect(lsRemote(ctx, 'main')).not.toBe(baseSha);
        const result = await extractCard(input, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh });
        expect(result.action).toBe('extracted');
        expect(result.journal.plan.baseSha).toBe(baseSha);
        expect(result.journal.plan.standalone.sha).toBe(planned.standalone.sha);
        expect(result.journal.plan.remainder.sha).toBe(planned.remainder.sha);
        expect(lsRemote(ctx, planned.remainder.ref)).toBe(planned.remainder.sha);
      } finally { rmSync(stateDir, { recursive: true, force: true }); }
    });
  }, 30000);

  it('resumes the same card after a partial push even if the retry reports findings on another card', async () => {
    await withNarrowClone(async ctx => {
      const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
      try {
        await sealedBatch(ctx, stateDir);
        const d = doubles();
        const first = { pr: 50, findings: [finding('backlog/5202-card.md', { summary: 'original card finding' })], laneDir: ctx.clone };
        await expect(extractCard(first, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh, crashAt: 'push-0' })).rejects.toThrow('crash');
        const planned = JSON.parse(readFileSync(join(stateDir, 'extractions/org-repo-50.json'), 'utf8')).plan;
        const result = await extractCard({ ...first, findings: [finding('backlog/5203-card.md', { summary: 'retry finding on another card' })] }, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh });
        expect(result.action).toBe('extracted');
        expect(result.journal.plan.standalone).toEqual(planned.standalone);
        expect(result.journal.plan.remainder.sha).toBe(planned.remainder.sha);
        // The standalone PR gets the findings that rejected ITS card, not the retry's.
        expect(d.postedBodies).toHaveLength(1);
        expect(d.postedBodies[0]).toContain('original card finding');
        expect(d.postedBodies[0]).not.toContain('retry finding on another card');
        expect(result.journal.findings).toEqual(first.findings);
      } finally { rmSync(stateDir, { recursive: true, force: true }); }
    });
  }, 30000);

  describe('refusals that never overwrite a ref', () => {
    it('refuses `ref-exists` when the standalone ref is already on the remote at another sha', async () => {
      await withNarrowClone(async ctx => {
        const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
        try {
          const { state } = await sealedBatch(ctx, stateDir);
          const d = doubles();
          const squatter = `lane/card-extract-5202-${state.members[1].commitSha.slice(0, 7)}`;
          ctx.seedOriginBranch(squatter, { 'other.md': 'someone else\n' }, 'main');
          const squatterSha = lsRemote(ctx, squatter);
          const result = await extractCard({ pr: 50, findings: [finding('backlog/5202-card.md')], laneDir: ctx.clone }, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh });
          expect(result).toEqual({ action: 'refuse', reason: 'ref-exists' });
          expect(lsRemote(ctx, squatter)).toBe(squatterSha);
          expect(d.calls).toEqual([]);
        } finally { rmSync(stateDir, { recursive: true, force: true }); }
      });
    }, 30000);

    it('refuses `ff-reject` when the remote rejects the push as non-fast-forward, opening nothing', async () => {
      await withNarrowClone(async ctx => {
        const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
        try {
          await sealedBatch(ctx, stateDir);
          const d = doubles();
          // A remote that reports a lost race, as a concurrent push to the same ref would.
          const hook = join(ctx.origin, 'hooks', 'pre-receive');
          mkdirSync(join(ctx.origin, 'hooks'), { recursive: true });
          writeFileSync(hook, '#!/bin/sh\necho "non-fast-forward: ref moved" >&2\nexit 1\n');
          chmodSync(hook, 0o755);
          const result = await extractCard({ pr: 50, findings: [finding('backlog/5202-card.md')], laneDir: ctx.clone }, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh });
          expect(result).toEqual({ action: 'refuse', reason: 'ff-reject' });
          expect(d.calls).toEqual([]);
        } finally { rmSync(stateDir, { recursive: true, force: true }); }
      });
    }, 30000);

    it('refuses `lease-held` while another run holds the extraction lease', async () => {
      await withNarrowClone(async ctx => {
        const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
        try {
          await sealedBatch(ctx, stateDir);
          const d = doubles();
          mkdirSync(join(stateDir, 'extractions'), { recursive: true });
          expect(acquireLease(join(stateDir, 'extractions/org-repo-50.json.lock'), 'other-run', Date.now(), 60 * 60_000)).toBeTruthy();
          const result = await extractCard({ pr: 50, findings: [finding('backlog/5202-card.md')], laneDir: ctx.clone }, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh });
          expect(result).toEqual({ action: 'refuse', reason: 'lease-held' });
          expect(d.calls).toEqual([]);
        } finally { rmSync(stateDir, { recursive: true, force: true }); }
      });
    }, 30000);
  });

  describe('a failed GitHub call while holding does not lose the human signal', () => {
    // `failOnce('edit')` makes the first `gh pr edit` throw (as a rate limit would); calls that fail are not recorded.
    const flaky = (d, verb) => {
      let armed = true;
      return args => {
        if (armed && args[1] === verb) { armed = false; throw new Error('gh: API rate limit exceeded'); }
        return d.gh(args);
      };
    };
    const labels = d => d.calls.filter(call => call[2] === 'edit' && call.includes('review:human'));
    const comments = d => d.calls.filter(call => call[2] === 'comment');

    // The comment goes first and the label last, so a failed comment never leaves the label set with nothing explained.
    it.each([['comment', 0, 0], ['edit', 0, 1]])('retries the comment and label after a failed `gh pr %s`', async (verb, labelsBeforeRetry, commentsBeforeRetry) => {
      await withNarrowClone(async ctx => {
        const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
        try {
          await sealedBatch(ctx, stateDir);
          const d = doubles();
          const gh = flaky(d, verb);
          const input = { pr: 50, findings: [finding('scripts/gate.mjs')], laneDir: ctx.clone };
          await expect(extractCard(input, { stateDir, exec: d.exec, gh, auditCardHead: () => ({ ok: true }) })).rejects.toThrow('rate limit');
          expect(labels(d)).toHaveLength(labelsBeforeRetry);
          expect(comments(d)).toHaveLength(commentsBeforeRetry);
          // The retry finishes whichever effect is still owed, and applies each exactly once overall.
          const result = await extractCard(input, { stateDir, exec: d.exec, gh, auditCardHead: () => ({ ok: true }) });
          expect(result.action).toBe('hold');
          expect(labels(d)).toHaveLength(1);
          expect(comments(d)).toHaveLength(1);
          // Then it is settled: a further run sends nothing.
          const before = d.calls.length;
          expect((await extractCard(input, { stateDir, exec: d.exec, gh, auditCardHead: () => ({ ok: true }) })).action).toBe('hold');
          expect(d.calls).toHaveLength(before);
        } finally { rmSync(stateDir, { recursive: true, force: true }); }
      });
    }, 30000);
  });

  it.each([
    ['no card file', [{ summary: 'gate says no' }]],
    ['two card files', [finding('backlog/5201-card.md'), finding('backlog/5203-card.md')]],
    ['a non-card file', [finding('scripts/gate.mjs')]],
  ])('holds for a human when a finding cites %s, extracting and dropping nothing', async (_name, findings) => {
    await withNarrowClone(async ctx => {
      const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
      try {
        const { state } = await sealedBatch(ctx, stateDir);
        const d = doubles();
        const refsBefore = ctx.git(['ls-remote', '--refs', 'origin']);
        const result = await extractCard({ pr: 50, findings, laneDir: ctx.clone }, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh });
        expect(result.action).toBe('hold');
        expect(result.reason).toBeTruthy();
        expect(ctx.git(['ls-remote', '--refs', 'origin'])).toBe(refsBefore);
        expect(d.calls.some(call => call[2] === 'close' || call[2] === 'open-pr')).toBe(false);
        expect(d.calls.some(call => call.includes('review:human'))).toBe(true);
        expect(readdirSync(stateDir)).not.toContain('sealed');
        // Held once: a rerun neither re-comments nor extracts.
        const before = d.calls.length;
        expect((await extractCard({ pr: 50, findings: [finding('backlog/5202-card.md')], laneDir: ctx.clone }, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh })).action).toBe('hold');
        expect(d.calls).toHaveLength(before);
        expect(findBatchState({ stateDir, pr: 50 }).state.headSha).toBe(state.headSha);
      } finally { rmSync(stateDir, { recursive: true, force: true }); }
    });
  }, 30000);

  it('refuses a batch whose remote head moved, and an unsealed batch', async () => {
    await withNarrowClone(async ctx => {
      const stateDir = mkdtempSync(join(tmpdir(), 'extract-'));
      try {
        const { statePath, state } = await sealedBatch(ctx, stateDir);
        const d = doubles();
        const input = { pr: 50, findings: [finding('backlog/5202-card.md')], laneDir: ctx.clone };
        atomicRecord(statePath, { ...state, kind: 'prevention', repo: 'org/repo', pr: 50 });
        expect(await extractCard(input, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh })).toEqual({ action: 'refuse', reason: 'batch-not-sealed' });
        atomicRecord(statePath, { ...state, kind: 'prevention', repo: 'org/repo', pr: 50, sealedAt: 'x', headSha: 'a'.repeat(40) });
        expect(await extractCard(input, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh })).toEqual({ action: 'refuse', reason: 'head-mismatch' });
        expect(d.calls).toEqual([]);
        expect(await extractCard({ ...input, pr: 999 }, { stateDir, auditCardHead: () => ({ ok: true }), exec: d.exec, gh: d.gh })).toEqual({ action: 'refuse', reason: 'unknown-batch' });
      } finally { rmSync(stateDir, { recursive: true, force: true }); }
    });
  }, 30000);
});


// Audit-specific cases isolate HOME/config, time, cwd, transports and every state path.
afterEach(() => vi.unstubAllEnvs());
async function withAuditExtraction(test) {
  const home = mkdtempSync(join(tmpdir(), 'extract-audit-home-'));
  vi.stubEnv('HOME', home);
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  vi.stubEnv('GIT_AUTHOR_DATE', '2026-10-07T00:00:00Z');
  vi.stubEnv('GIT_COMMITTER_DATE', '2026-10-07T00:00:00Z');
  try {
    await withNarrowClone(async ctx => {
      const stateDir = join(home, 'state'); mkdirSync(stateDir);
      let now = Date.parse('2026-10-07T00:00:00Z');
      await sealedBatch(ctx, stateDir, { clock: () => now, remote: ctx.origin });
      const d = doubles();
      const journalPath = join(stateDir, 'extractions/org-repo-50.json');
      const input = { pr: 50, findings: [finding('backlog/5202-card.md')], laneDir: ctx.clone };
      const opts = { stateDir, exec: d.exec, gh: d.gh, clock: () => now, remote: ctx.origin,
        auditCardHead: () => ({ ok: true }) };
      const f = { ctx, stateDir, d, input, opts, journalPath, lockPath: journalPath + '.lock',
        read: () => JSON.parse(readFileSync(journalPath, 'utf8')), setNow: value => { now = value; }, now: () => now };
      await test(f);
    });
  } finally { rmSync(home, { recursive: true, force: true }); }
}
const opens = d => d.calls.filter(call => call[2] === 'open-pr');
const auditOutput = sha => JSON.stringify({ head: sha, verdict: 'NOT WEAKENED' });
const absentFor = sha => ({ ok: false, sha, reason: 'canonical-audit-missing',
  message: `no canonical codex-audit record for ${sha} with coverage of origin/main` });

it('T6 audits both exact extracted heads after lookup and before their open-pr', async () => {
  await withAuditExtraction(async f => {
    const auditCardHead = vi.fn(({ ref, sha, repoDir }) => {
      expect(repoDir).toBe(f.ctx.clone);
      expect(f.d.calls.at(-1)).toEqual(['gh', 'pr', 'list', '--repo', 'org/repo', '--head', ref, '--state', 'all', '--json', 'number']);
      f.d.calls.push(['audit', sha]); return { ok: true };
    });
    const result = await extractCard(f.input, { ...f.opts, auditCardHead });
    expect(auditCardHead.mock.calls.map(([a]) => a.sha)).toEqual([result.journal.plan.standalone.sha, result.journal.plan.remainder.sha]);
    for (const call of opens(f.d)) {
      const index = f.d.calls.indexOf(call), sha = call.find(a => a.startsWith('--sha=')).slice(6);
      expect(f.d.calls[index - 1]).toEqual(['audit', sha]);
    }
  });
}, 30000);
it.each(['standalone', 'remainder'])('T6 refuses the %s audit and preserves only previously journaled PRs', async head => {
  await withAuditExtraction(async f => {
    const auditCardHead = vi.fn(({ sha }) => sha === f.read().plan[head].sha ? { ok: false, reason: 'canonical-audit-failed' } : { ok: true });
    await expect(extractCard(f.input, { ...f.opts, auditCardHead })).rejects.toThrow('canonical-audit: canonical-audit-failed');
    expect(opens(f.d)).toHaveLength(head === 'standalone' ? 0 : 1);
    expect(f.read().standalonePr).toBe(head === 'standalone' ? undefined : 101);
    expect(f.read().remainderPr).toBeUndefined();
  });
}, 30000);
it('T6b listed PRs skip both fetch and audit even when the remote refs have disappeared', async () => {
  await withAuditExtraction(async f => {
    await expect(extractCard(f.input, { ...f.opts, crashAt: 'pushed' })).rejects.toThrow('crash');
    const { plan } = f.read();
    for (const [i, entry] of [plan.standalone, plan.remainder].entries()) {
      f.d.prs[entry.ref] = 201 + i;
      f.ctx.git(['update-ref', '-d', 'refs/heads/' + entry.ref], { cwd: f.ctx.origin });
      expect(() => f.ctx.git(['cat-file', '-e', entry.sha])).toThrow();
    }
    const auditCardHead = vi.fn(() => ({ ok: true }));
    expect((await extractCard(f.input, { ...f.opts, auditCardHead })).action).toBe('extracted');
    expect(auditCardHead).not.toHaveBeenCalled(); expect(opens(f.d)).toEqual([]);
    for (const entry of [plan.standalone, plan.remainder]) expect(() => f.ctx.git(['cat-file', '-e', entry.sha])).toThrow();
  });
}, 30000);
it('T7 fetches both absent objects into the audit checkout and audits with that cwd and exact head', async () => {
  await withAuditExtraction(async f => {
    await expect(extractCard(f.input, { ...f.opts, crashAt: 'pushed' })).rejects.toThrow('crash');
    const { plan } = f.read(), audited = new Set(), auditCalls = [];
    for (const entry of [plan.standalone, plan.remainder]) expect(() => f.ctx.git(['cat-file', '-e', entry.sha])).toThrow();
    const check = ({ sha }) => audited.has(sha) ? { ok: true, sha } : absentFor(sha);
    const exec = (cmd, args, options) => {
      if (args[0].endsWith('codex-audit.mjs')) {
        const sha = args.find(a => a.startsWith('--head=')).slice(7);
        expect(f.ctx.git(['cat-file', '-t', sha], { cwd: options.cwd }).trim()).toBe('commit');
        expect(options.cwd).toBe(f.ctx.clone); auditCalls.push(sha); audited.add(sha); return auditOutput(sha);
      }
      return f.d.exec(cmd, args, options);
    };
    await extractCard(f.input, { ...f.opts, auditCardHead: undefined, check, exec });
    expect(auditCalls).toEqual([plan.standalone.sha, plan.remainder.sha]);
    for (const entry of [plan.standalone, plan.remainder]) expect(f.ctx.git(['cat-file', '-t', entry.sha]).trim()).toBe('commit');
  });
}, 30000);
it.each(['deleted', 'moved'])('T7 refuses a %s remote head on a pushed resume without audit or open', async change => {
  await withAuditExtraction(async f => {
    await expect(extractCard(f.input, { ...f.opts, crashAt: 'pushed' })).rejects.toThrow('crash');
    const before = readFileSync(f.journalPath, 'utf8'), { plan } = f.read();
    f.ctx.git(change === 'deleted' ? ['update-ref', '-d', 'refs/heads/' + plan.standalone.ref]
      : ['update-ref', 'refs/heads/' + plan.standalone.ref, plan.baseSha], { cwd: f.ctx.origin });
    const auditCardHead = vi.fn(() => ({ ok: true }));
    await expect(extractCard(f.input, { ...f.opts, auditCardHead })).rejects.toThrow('canonical-audit: head-' + (change === 'deleted' ? 'unavailable' : 'mismatch'));
    expect(auditCardHead).not.toHaveBeenCalled(); expect(opens(f.d)).toEqual([]);
    expect(readFileSync(f.journalPath, 'utf8')).toBe(before);
  });
}, 30000);
it.each(['standalone', 'remainder'].flatMap(head => ['expired', 'successor'].map(loss => [head, loss])))
('T8 stops all effects and journal writes when the %s audit loses its lease (%s)', async (head, loss) => {
  await withAuditExtraction(async f => {
    let before, boundary; const audited = new Set();
    const check = ({ sha }) => audited.has(sha) ? { ok: true, sha } : absentFor(sha);
    const exec = (cmd, args, options) => {
      if (args[0].endsWith('codex-audit.mjs')) {
        const sha = args.find(a => a.startsWith('--head=')).slice(7); audited.add(sha);
        if (sha === f.read().plan[head].sha) {
          before = readFileSync(f.journalPath, 'utf8'); boundary = f.d.calls.length;
          const lease = JSON.parse(readFileSync(f.lockPath, 'utf8'));
          if (loss === 'expired') f.setNow(lease.expiresAt + 1);
          else writeFileSync(f.lockPath, JSON.stringify({ ...lease, token: 'successor' }));
        }
        return auditOutput(sha);
      }
      return f.d.exec(cmd, args, options);
    };
    await expect(extractCard(f.input, { ...f.opts, auditCardHead: undefined, check, exec })).rejects.toThrow('lease-held');
    expect(before).toEqual(expect.any(String));
    expect(f.d.calls.slice(boundary)).toEqual([]);
    expect(readFileSync(f.journalPath, 'utf8')).toBe(before);
    expect(opens(f.d)).toHaveLength(head === 'standalone' ? 0 : 1);
  });
}, 30000);
it('T8 refuses a short audit lease before any Codex call', async () => {
  await withAuditExtraction(async f => {
    const auditCardHead = vi.fn(() => ({ ok: true }));
    await expect(extractCard(f.input, { ...f.opts, auditCardHead, leaseMs: 14 * 60_000 })).rejects.toThrow('canonical-audit: lease-short');
    expect(auditCardHead).not.toHaveBeenCalled(); expect(opens(f.d)).toEqual([]);
  });
}, 30000);
it('T8 bounds both audit and open timeouts by the live remaining lease, with explicit reserves', async () => {
  await withAuditExtraction(async f => {
    const audited = new Set(), initial = f.now(), timeouts = [];
    const gh = args => {
      if (args[1] === 'list' && !audited.size) f.setNow(initial + 16 * 60_000);
      return f.d.gh(args);
    };
    const check = ({ sha }) => audited.has(sha) ? { ok: true, sha } : absentFor(sha);
    const exec = (cmd, args, options) => {
      if (args[0].endsWith('codex-audit.mjs')) {
        timeouts.push(options.timeout);
        const sha = args.find(a => a.startsWith('--head=')).slice(7); audited.add(sha);
        f.setNow(f.now() + 60_000); return auditOutput(sha);
      }
      if (args[1] === 'open-pr') {
        const expiry = JSON.parse(readFileSync(f.lockPath, 'utf8')).expiresAt;
        expect(options.timeout).toBe(Math.min(45 * 60_000, expiry - f.now() - 60_000));
        expect(options.timeout).toBeLessThanOrEqual(expiry - f.now() - 60_000);
      }
      return f.d.exec(cmd, args, options);
    };
    await extractCard(f.input, { ...f.opts, auditCardHead: undefined, check, exec, gh });
    expect(timeouts).toEqual([34 * 60_000, 33 * 60_000]);
    expect(opens(f.d)).toHaveLength(2);
  });
}, 30000);
it.each(['standalone', 'remainder'])('T8b loss during %s open writes no PR or later effects; a fresh run discovers it', async head => {
  await withAuditExtraction(async f => {
    let before, boundary, ref;
    const auditCardHead = vi.fn(() => { f.setNow(f.now() + 20 * 60_000); return { ok: true }; });
    const exec = (cmd, args, options) => {
      const result = f.d.exec(cmd, args, options);
      if (args[1] === 'open-pr' && args.includes('--sha=' + f.read().plan[head].sha)) {
        before = readFileSync(f.journalPath, 'utf8'); boundary = f.d.calls.length;
        ref = f.read().plan[head].ref;
        const lease = JSON.parse(readFileSync(f.lockPath, 'utf8'));
        expect(options.timeout).toBe(Math.min(45 * 60_000, lease.expiresAt - f.now() - 60_000));
        f.setNow(lease.expiresAt + 1);
      }
      return result;
    };
    await expect(extractCard(f.input, { ...f.opts, exec, auditCardHead })).rejects.toThrow('lease-held');
    expect(f.d.calls.slice(boundary)).toEqual([]);
    expect(readFileSync(f.journalPath, 'utf8')).toBe(before);
    expect(f.read()[head + 'Pr']).toBeUndefined();
    const callsBefore = f.d.calls.length, auditsBefore = auditCardHead.mock.calls.length;
    // Deleting that ref proves the listed-PR retry cannot fetch it.
    f.ctx.git(['update-ref', '-d', 'refs/heads/' + ref], { cwd: f.ctx.origin });
    expect((await extractCard(f.input, { ...f.opts, auditCardHead })).action).toBe('extracted');
    const retry = f.d.calls.slice(callsBefore);
    expect(retry.filter(call => call[2] === 'open-pr' && call.includes('--ref=' + ref))).toEqual([]);
    expect(auditCardHead.mock.calls.slice(auditsBefore).some(([a]) => a.ref === ref)).toBe(false);
  });
}, 30000);
