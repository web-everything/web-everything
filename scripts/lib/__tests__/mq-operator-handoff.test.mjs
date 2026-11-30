// @vitest-environment node
// @repo-scanning-test scope=files — scans an injected temporary source tree.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse } from 'acorn';
import { classifyMqHandoff, MQ_HANDOFF_HOLD_CODES } from '../mq-operator-handoff.mjs';
import { decideMqSameHead } from '../drain-queue-safety.mjs';
import { scopedScanFiles } from '../repo-scan-tests.mjs';

const history = ['cancelled-retries-spent', 'removals-over-cap', 'infra-retries-spent'];
const codes = [...history, 'exact-test-unproven', 'requeued-without-evidence', 'first-failure', null];
const logs = ['job-cap', 'derived-only', null];
const owner = value => classifyMqHandoff(value).owner;

describe('code-owned merge-queue handoff', () => {
  it('admits exactly the five admission patterns', () => {
    for (const hold of [true, false]) for (const cause of ['head-failed', 'unknown', null])
      for (const code of codes) for (const logCode of logs) {
        const expected = !hold ? 'drain' : cause === 'head-failed'
          && (history.includes(code) || code === 'first-failure' && logCode !== null) ? 'operator' : 'none';
        expect(owner({ hold, cause, code, logCode }), JSON.stringify({ hold, cause, code, logCode })).toBe(expected);
      }
  });
  it('refuses exact-test-unproven and requeued-without-evidence even with job-cap or derived-only', () => {
    for (const code of ['exact-test-unproven', 'requeued-without-evidence']) for (const logCode of logs.slice(0, 2))
      expect(owner({ hold: true, cause: 'head-failed', code, logCode })).toBe('none');
  });
  it('history codes admit whatever the evidence code is', () => {
    for (const code of history) for (const logCode of [...logs, 'unreadable', undefined])
      expect(owner({ hold: true, cause: 'head-failed', code, logCode })).toBe('operator');
  });
  it('first-failure admits only job-cap and derived-only', () => {
    for (const logCode of [null, undefined, '', 'unreadable', 'rerun-pending'])
      expect(owner({ hold: true, cause: 'head-failed', code: 'first-failure', logCode })).toBe('none');
  });
  it('unknown future hold codes refuse', () => {
    expect(owner({ hold: true, cause: 'head-failed', code: 'new-code', logCode: 'job-cap' })).toBe('none');
  });

  it.each([
    ['cancelled-retries-spent', 2, 2, { infra: 'cancelled-regroup', mqCancelledRetryMax: 2, mergeState: 'CLEAN' }],
    ['removals-over-cap', 3, 2, null], ['infra-retries-spent', 2, 2, null],
    ['exact-test-unproven', 2, 1, null], ['requeued-without-evidence', 1, 1, null], ['first-failure', 1, 0, null],
  ])('the decision emits %s at its history branch', (code, removals, adds, retryEvidence) => {
    const head = 'a'.repeat(40);
    const nodes = [];
    for (let i = 0; i < Math.max(removals, adds); i++) {
      if (i < removals) nodes.push({ __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks',
        beforeCommit: { parents: { nodes: [{ oid: 'b'.repeat(40) }, { oid: head }] } } });
      if (i < adds) nodes.push({ __typename: 'AddedToMergeQueueEvent' });
    }
    const decision = decideMqSameHead({ pr: 1, head, timeline: { nodes, hasPreviousPage: false }, retryEvidence });
    expect(decision.hold).toBe(true);
    expect(decision.code).toBe(code);
    expect(Object.keys(decision)).toEqual(['hold', 'line']);
  });
  it('an uncoded hold exposes null without changing its enumerable shape', () => {
    const decision = decideMqSameHead({ head: 'invalid' });
    expect(decision.code).toBeNull();
    expect(Object.keys(decision)).toEqual(['hold', 'line']);
  });

  let root;
  const sourcePath = 'scripts/lib/drain-queue-safety.mjs';
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mq-handoff-codes-'));
    mkdirSync(dirname(join(root, sourcePath)), { recursive: true });
    // The imported function is the candidate implementation; all filesystem reads use the injected tree.
    writeFileSync(join(root, sourcePath), `(${decideMqSameHead.toString()})`);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  function holdCodes(repoRoot, env) {
    return scopedScanFiles([sourcePath], env).flatMap(file => {
      const found = [];
      function walk(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'CallExpression' && node.callee.name === 'hold') {
          const code = node.arguments[1];
          if (code) {
            if (code.type !== 'Literal') throw new Error('hold code requires an explicit ruling');
            found.push(code.value);
          } else found.push(null);
        }
        for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(walk); else walk(value);
      }
      walk(parse(readFileSync(join(repoRoot, file), 'utf8'), { ecmaVersion: 2020 }));
      return found;
    });
  }
  it('every hold code in decideMqSameHead has a ruling', () => {
    const found = holdCodes(root, {});
    expect(found.length).toBeGreaterThan(6);
    expect([...new Set(found)].sort()).toEqual([...MQ_HANDOFF_HOLD_CODES].sort());
    expect(holdCodes(root, { VERIFY_SCAN_FILES: JSON.stringify(['unrelated.mjs']) })).toEqual([]);
  });
  it('detects a new unrated code in an injected source tree', () => {
    writeFileSync(join(root, sourcePath), "function candidate(){ return hold('reason', 'unrated'); }");
    expect(holdCodes(root, {}).filter(code => !MQ_HANDOFF_HOLD_CODES.includes(code))).toEqual(['unrated']);
  });
});
