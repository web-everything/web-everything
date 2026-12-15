import { describe, expect, it, vi } from 'vitest';
import { openPrOperation } from '../open-pr.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createOpenPrSinks, createPrLandRunner } from '../open-pr-io.mjs';

const sha = 'a'.repeat(40);
const main = 'b'.repeat(40);

function fixture(overrides = {}) {
  const spawn = vi.fn((_cmd, argv) => ({ status: 0,
    stdout: JSON.stringify(argv.includes('--check') ? { reason: 'check-ok' } : { pr: 7379 }) }));
  const run = createPrLandRunner({
    env: {}, spawn, canonicalAudit: () => ({ ok: true, sha }),
    prePrReview: () => ({ action: 'pass' }), prepGate: () => ({ ok: true }),
    ...overrides,
  });
  return { run, spawn };
}

describe('sibling-base admission with injected publishing IO', () => {
  it('requires an authorized, matching, unrevoked waiver before forwarding a WEAKENED continuation', () => {
    const entry = { ref: 'lane/parent', sha: main, ruling: 'R1085', findings: ['disclosed finding'],
      actor: 'operator', quote: 'approved', at: '2026-12-15T00:00:00Z' };
    const record = { ref: entry.ref, sha: main, tests: 'green', audit: 'WEAKENED',
      auditRuling: entry.ruling, auditDisclosed: entry.findings };
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      for (const kind of ['missing', 'ref', 'sha', 'ruling', 'findings', 'revoked', 'unreadable', 'authorized']) {
        const waiver = { ...entry, ...(kind === 'ref' ? { ref: 'lane/other' } : {}),
          ...(kind === 'sha' ? { sha } : {}), ...(kind === 'ruling' ? { ruling: 'R999' } : {}),
          ...(kind === 'findings' ? { findings: ['different finding'] } : {}) };
        const readWaiverFile = vi.fn(path => {
          if (path.endsWith('waiver-requests.jsonl')) {
            if (kind === 'unreadable') throw new Error('unreadable revocations');
            return kind === 'revoked' ? JSON.stringify({ ref: entry.ref, sha: main, ruling: 'WITHDRAWN' }) : '';
          }
          if (path.endsWith('ruled-weakened.jsonl')) return kind === 'missing' ? '' : JSON.stringify(waiver);
          return '{}';
        });
        const refusal = { ok: false, reason: 'sibling-base', detail: 'carried parent' };
        const siblingBase = vi.fn(args => args.continues ? { ok: true } : refusal);
        const f = fixture({ env: { HOME: '/fixture' }, siblingBase, readWaiverFile,
          readRecords: () => JSON.stringify(record) });
        const baseline = f.run({ argv: ['--ref=lane/own'] });
        expect(readWaiverFile).not.toHaveBeenCalled();
        const result = f.run({ argv: ['--ref=lane/own'], continues: 'lane/parent@' + main });
        if (kind === 'authorized') {
          expect(result.outcome).toBe('opened');
          expect(siblingBase.mock.calls.at(-1)[0].continues).toEqual({ lane: entry.ref, sha: main });
        } else {
          expect(result, kind).toMatchObject({ outcome: 'refused', reason: baseline.reason, detail: baseline.detail });
          expect(siblingBase.mock.calls.at(-1)[0], kind).not.toHaveProperty('continues');
          expect(f.spawn.mock.calls.at(-1)[1]).toContain('--check');
        }
      }
    } finally { stderr.mockRestore(); }
  });
  it('keeps the default history check active when spawn is injected', () => {
    const git = vi.fn(args => {
      if (args[0] === 'rev-parse') return args.at(-1).startsWith('refs/remotes/origin/main') ? main : sha;
      if (args[0] === 'rev-list') return args.includes('--parents') ? `${sha} ${main}\n` : `${sha}\n`;
      if (args[0] === 'for-each-ref') return '';
      throw new Error(`unexpected Git read: ${args.join(' ')}`);
    });
    const f = fixture({ git });
    expect(f.run({ argv: ['--ref=lane/own'] })).toMatchObject({ outcome: 'opened', pr: 7379 });
    expect(git).toHaveBeenCalledWith(
      ['rev-parse', '--verify', '--end-of-options', `${sha}^{commit}`], expect.any(Object));
    expect(git.mock.calls.some(([args]) => args[0] === 'for-each-ref')).toBe(true);
    expect(git.mock.calls.some(([args]) => args[0] === 'rev-list' && args.includes('--parents'))).toBe(true);
    expect(f.spawn).toHaveBeenCalledOnce();
    expect(f.spawn.mock.calls[0][1]).not.toContain('--check');
  });

  it.each([false, true])('refuses unreadable history despite a successful child, check=%s', checking => {
    const git = vi.fn(() => { throw new Error('objects unavailable'); });
    const f = fixture({ git });
    const result = f.run({ argv: ['--ref=lane/own', ...(checking ? ['--check'] : [])] });
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
    expect(result.detail).toContain('objects unavailable');
    expect(result.detail).toContain('clean lane');
    expect(git).toHaveBeenCalled();
    expect(f.spawn).toHaveBeenCalledOnce();
    expect(f.spawn.mock.calls[0][1]).toContain('--check');
  });

  it('allows other gate fixtures to inject history evidence explicitly, preserving the audited SHA and parent', () => {
    const git = vi.fn(() => { throw new Error('fixture must not read Git'); });
    const siblingBase = vi.fn(() => ({ ok: true }));
    const f = fixture({ git, siblingBase });
    expect(f.run({ argv: ['--ref=lane/own', '--sha=HEAD', '--base=lane/parent'] }).outcome).toBe('opened');
    expect(siblingBase).toHaveBeenCalledOnce();
    expect(siblingBase).toHaveBeenCalledWith({ git, ref: 'lane/own', sha, base: 'lane/parent' });
    expect(git).not.toHaveBeenCalled();
    expect(f.spawn.mock.calls[0][1]).toContain(`--sha=${sha}`);
  });

  it('skips sibling history on --dry-run: a refusing or throwing checker is never consulted', () => {
    for (const siblingBase of [
      vi.fn(() => ({ ok: false, reason: 'sibling-base', detail: 'carried lane' })),
      vi.fn(() => { throw new Error('history unreadable'); }),
    ]) {
      const f = fixture({ siblingBase });
      const result = f.run({ argv: ['--ref=lane/own', '--dry-run'] });
      expect(result.outcome).not.toBe('refused');
      expect(siblingBase).not.toHaveBeenCalled();
      expect(f.spawn).toHaveBeenCalledOnce();
      expect(f.spawn.mock.calls[0][1]).toContain('--dry-run');
      expect(f.spawn.mock.calls[0][1]).not.toContain('--check');
    }
  });

  it('fails closed in the runner when siblingBase throws or returns no decision (outside --dry-run)', () => {
    for (const siblingBase of [
      vi.fn(() => { throw new Error('history unreadable'); }),
      vi.fn(() => undefined),
      vi.fn(() => ({})),
      vi.fn(() => ({ ok: 'yes' })),
    ]) {
      const f = fixture({ siblingBase });
      const result = f.run({ argv: ['--ref=lane/own'] });
      expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base-unknown' });
      expect(result.blockers).toContainEqual(expect.objectContaining({ gate: 'sibling-base', reason: 'sibling-base-unknown' }));
      expect(siblingBase).toHaveBeenCalledOnce();
      expect(f.spawn).toHaveBeenCalledOnce();
      expect(f.spawn.mock.calls[0][1]).toContain('--check');
    }
  });

  it('does not read Git for the default history checker on --dry-run', () => {
    const git = vi.fn(() => { throw new Error('dry-run must not read Git'); });
    const f = fixture({ git });
    expect(f.run({ argv: ['--ref=lane/own', '--dry-run'] }).outcome).not.toBe('refused');
    expect(git).not.toHaveBeenCalled();
  });

  it('a sibling-base refusal survives an audited pre-PR-review bypass: only --check reaches pr-land', () => {
    const siblingBase = vi.fn(() => ({ ok: false, reason: 'sibling-base', detail: 'Unmerged sibling lanes carried by this branch: lane/7357' }));
    const prePrReview = () => ({ action: 'pass', bypass: { actor: 'nic', reason: 'hotfix', operatorInstruction: 'ship it' } });
    const f = fixture({ siblingBase, prePrReview });
    const result = f.run({ argv: ['--ref=lane/own'], skipPrePrReview: 'hotfix', actor: 'nic', operatorInstruction: 'ship it' });
    expect(result).toMatchObject({ outcome: 'refused', reason: 'sibling-base' });
    expect(result.blockers).toContainEqual(expect.objectContaining({ gate: 'sibling-base', reason: 'sibling-base' }));
    expect(siblingBase).toHaveBeenCalledOnce();
    expect(f.spawn).toHaveBeenCalledOnce();
    expect(f.spawn.mock.calls[0][1]).toContain('--check');
  });
});


it('continues survives planning, the submit payload and the sink', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'continuation-wiring-'));
  try {
    const git = vi.fn(() => { throw new Error('unexpected Git read'); });
    const siblingBase = vi.fn(() => ({ ok: true }));
    const readRecords = vi.fn(() => JSON.stringify({ ref: 'lane/7357', sha: main, tests: 'green', audit: 'NOT WEAKENED' }));
    const run = createPrLandRunner({ cwd, git, siblingBase, readRecords, env: {},
      canonicalAudit: () => ({ ok: true, sha }), prePrReview: () => ({ action: 'pass' }),
      prepGate: () => ({ ok: true }), readPrepBody: () => '',
      spawn: () => ({ status: 0, stdout: JSON.stringify({ pr: 7379 }) }),
    });
    const decl = openPrOperation({ parkLabels: ['review:pending'] });
    const step = name => decl.steps.find(s => s.name === name).step;
    for (const continues of ['lane/7357@' + main, undefined]) {
      siblingBase.mockClear();
      const verdict = step('plan').fn({ input: { ref: 'lane/own', base: 'main', bodyFile: join(cwd, 'body.md'), mode: 'park', parkLabel: 'review:pending', continues } });
      const payload = step('submit').effects({ verdict })[0].payload;
      await createOpenPrSinks({ run })['open-pr.submit'](payload);
      expect(siblingBase).toHaveBeenCalledWith({ git, ref: 'lane/own', sha, base: 'main',
        ...(continues ? { continues: { lane: 'lane/7357', sha: main } } : {}) });
    }
    expect(readRecords).toHaveBeenCalledOnce();
    expect(git).not.toHaveBeenCalled();
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});
