import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import * as readers from '../../supersede-watch.mjs';
import scenario, { probe, SCENARIO } from './supersede-count-token-by-owner.mjs';

function replay(options = {}) {
  const tempRoot = mkdtempSync(join(tmpdir(), 'supersede-owner-test-'));
  try {
    return probe({ readers, fixture: SCENARIO, tempRoot, ...options });
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

describe('supersede per-owner token replay', () => {
  it('routes open count, merged search and body edit by owner', () => {
    const report = replay();
    expect(scenario.judge(report)).toEqual([]);
    expect(report.reads).toHaveLength(7);
    expect(report.reads.every(read => read.owner === 'target-owner')).toBe(true);
  });

  it.each(['open count', 'merged search', 'body edit'])('rejects wrong-owner routing (%s)', kind => {
    const report = replay({
      // Keep the real refusal message inside the replay's bounded diagnostic, without fixture-path stack frames.
      run: (command, argv, options) => execFileSync(command, ['--stack-trace-limit=0', ...argv], options),
      argvTransform: argv => {
        const query = argv.find(arg => arg.startsWith('query='));
        const current = query.includes('search(') ? 'merged search' : query.includes('pullRequests(') ? 'open count' : 'body edit';
        // Reproduce the old abbreviated owner/name fields: the real shim must refuse before selecting a token.
        return current === kind ? argv.map(arg => arg.replace(/^owner=/, 'o=').replace(/^name=/, 'n=')) : argv;
      },
    });
    const verdict = scenario.judge(report).join('\n');
    expect(verdict).toContain(`${kind}:`);
    expect(verdict).toContain('unresolved GraphQL owner/name/repo fields');
    expect(report.reads.filter(read => read.kind === kind)).toEqual([]);
  });

  it('refuses missing readers and incomplete replay reports', () => {
    expect(scenario.judge(replay({ readers: {} }))).toHaveLength(6);
    expect(scenario.judge(null)).toEqual(['owner replay report missing; inspect fixture and retry']);
  });

  it.each(['timeout', 'malformed JSON'])('refuses %s from the shim', kind => {
    const report = replay({ run: () => {
      if (kind === 'timeout') throw Object.assign(new Error('fixture timeout'), { code: 'ETIMEDOUT' });
      return '{';
    } });
    expect(report.violations.some(reason => reason.startsWith('merged search:'))).toBe(true);
    expect(scenario.judge(report).length).toBeGreaterThan(0);
  });
});
