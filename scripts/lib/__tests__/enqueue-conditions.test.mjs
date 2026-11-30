import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readEnqueueConditions, enqueueConditionHold, resolveEnqueueConditionsDir } from '../enqueue-conditions.mjs';

const REPO = 'web-everything/web-everything', HEAD = 'a'.repeat(40), OTHER = 'b'.repeat(40);
const entry = () => ({ id: 'soak-six-eight', text: 'verify real soak', setAt: '2026-11-29', satisfied: {} });
const valid = (pr = 7) => ({ version: 1, repo: REPO, pr, conditions: [entry()] });
let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'conditions-reader-')); });
afterEach(() => { chmodSync(root, 0o700); rmSync(root, { recursive: true, force: true }); });
const path = (pr = 7, repo = REPO) => join(root, `${repo.replaceAll('/', '--')}--${pr}.json`);
const put = value => writeFileSync(path(), JSON.stringify(value));
const hold = (pr = 7, head = HEAD) => enqueueConditionHold({ store: readEnqueueConditions(root, REPO, pr), head });

describe('enqueue condition reader and pure gate', () => {
  it('null dir, missing dir or missing file means no conditions', () => {
    for (const dir of [null, join(root, 'missing'), root]) expect(readEnqueueConditions(dir, REPO, 7)).toEqual({ conditions: [] });
    expect(resolveEnqueueConditionsDir({ WE_UNDER_TEST: '1' })).toBeNull();
    expect(resolveEnqueueConditionsDir({ VITEST: '1' })).toBeNull();
    expect(resolveEnqueueConditionsDir({ VITEST: '1', WE_ENQUEUE_CONDITIONS_DIR: root })).toBe(root);
    expect(resolveEnqueueConditionsDir({ WE_COORDINATION_ROOT: root })).toBe(join(root, 'enqueue-conditions'));
  });
  it('only explicit test flags disable reads; false or unknown values keep unmet conditions held', () => {
    const dir = join(root, 'enqueue-conditions');
    mkdirSync(dir);
    writeFileSync(join(dir, `${REPO.replace('/', '--')}--7.json`), JSON.stringify(valid()));
    const reason = 'enqueue condition soak-six-eight unmet at aaaaaaaa: verify real soak';
    for (const flag of ['VITEST', 'WE_UNDER_TEST']) {
      for (const value of ['0', 'false', 'no', 'unexpected', '']) {
        const resolved = resolveEnqueueConditionsDir({ WE_COORDINATION_ROOT: root, [flag]: value });
        expect(enqueueConditionHold({ store: readEnqueueConditions(resolved, REPO, 7), head: HEAD }), `${flag}=${value}`).toBe(reason);
        expect(resolved).toBe(dir);
      }
      for (const value of ['1', 'true']) {
        const env = { WE_COORDINATION_ROOT: root, [flag]: value };
        expect(resolveEnqueueConditionsDir(env)).toBeNull();
        const resolved = resolveEnqueueConditionsDir({ ...env, WE_ENQUEUE_CONDITIONS_DIR: dir });
        expect(resolved).toBe(dir);
        expect(enqueueConditionHold({ store: readEnqueueConditions(resolved, REPO, 7), head: HEAD })).toBe(reason);
      }
    }
  });
  const bad = [
    ['root array', () => []], ['version', s => { s.version = 2; }],
    ['conditions object', s => { s.conditions = {}; }], ['repo mismatch', s => { s.repo = 'other/repo'; }],
    ...[0, -1, 1.5, '7', 8, Number.MAX_SAFE_INTEGER + 1].map(pr => [`pr ${pr}`, s => { s.pr = pr; }]),
    ['duplicate id', s => { s.conditions.push(entry()); }],
    ...['x', 'Bad-id', 'abc\n', 'a'.repeat(65)].map(id => [`bad id ${JSON.stringify(id)}`, s => { s.conditions[0].id = id; }]),
    ...['', 'x'.repeat(501), 'line\nbreak', '\u0000'].map(text => [`text ${JSON.stringify(text.slice(0, 10))}`, s => { s.conditions[0].text = text; }]),
    ['setAt', s => { s.conditions[0].setAt = 'x'; }],
    ['missing satisfied', s => { delete s.conditions[0].satisfied; }],
    ...[null, []].map(value => [`satisfied ${JSON.stringify(value)}`, s => { s.conditions[0].satisfied = value; }]),
    ...['a'.repeat(39), 'A'.repeat(40), 'main', HEAD + '\n'].map(key => [`satisfaction key ${key}`, s => { s.conditions[0].satisfied[key] = { note: 'yes', at: '2026-11-29' }; }]),
    ...[{ at: '2026-11-29' }, { note: 'yes', at: '2026-11-29', runId: 1 }, { note: '', at: '2026-11-29' },
      { note: 'x'.repeat(501), at: '2026-11-29' }, { note: 'yes', at: 'x' }, { note: '\n', at: '2026-11-29' }]
      .map((value, i) => [`satisfaction value ${i}`, s => { s.conditions[0].satisfied[HEAD] = value; }]),
    ...[null, [], 'clear', { at: '2026-11-29' }, { reason: 'yes', at: '2026-11-29', extra: 1 }, { reason: '', at: '2026-11-29' }, { reason: 'x'.repeat(501), at: '2026-11-29' }, { reason: 'line\nbreak', at: '2026-11-29' }, { reason: 'yes', at: 'x' }]
      .map((value, i) => [`cleared ${i}`, s => { s.conditions[0].cleared = value; }]),
  ];
  it.each(bad)('unreadable file holds that PR: %s', (_name, mutate) => {
    const s = valid(), result = mutate(s); put(result === undefined ? s : result);
    expect(hold()).toMatch(/unreadable.*fail closed/);
  });
  it.each(['{', 'x'.repeat(65537)])('invalid JSON or oversized bytes hold', bytes => {
    writeFileSync(path(), bytes); expect(hold()).toMatch(/unreadable.*fail closed/);
  });
  it('EACCES and EISDIR hold that PR', () => {
    put(valid()); chmodSync(path(), 0o000);
    try { expect(hold()).toMatch(/EACCES.*fail closed/); } finally { chmodSync(path(), 0o600); }
    rmSync(path()); mkdirSync(path()); expect(hold()).toMatch(/EISDIR.*fail closed/);
  });
  it('one corrupt file holds only its PR', () => {
    writeFileSync(path(1), '{'); const s = valid(2); s.conditions[0].satisfied[HEAD] = { note: 'green', at: '2026-11-29' };
    writeFileSync(path(2), JSON.stringify(s)); expect(hold(1)).toContain('unreadable'); expect(hold(2)).toBeNull(); expect(hold(3)).toBeNull();
  });
  it('unreadable directory holds every PR with the cause', () => {
    chmodSync(root, 0o000);
    try { for (const pr of [1, 2]) expect(hold(pr)).toContain('EACCES'); } finally { chmodSync(root, 0o700); }
    const fileDir = join(root, 'regular'); writeFileSync(fileDir, 'x');
    for (const pr of [1, 2]) expect(enqueueConditionHold({ store: readEnqueueConditions(fileDir, REPO, pr), head: HEAD })).toContain('ENOTDIR');
  });
  it('unmet reason names id and sha8 with text cut to 160; a new push re-holds', () => {
    const s = valid(); s.conditions[0].text = 'x'.repeat(200); put(s);
    expect(hold()).toBe(`enqueue condition soak-six-eight unmet at aaaaaaaa: ${'x'.repeat(160)}`);
    s.conditions[0].satisfied[OTHER] = { note: 'old', at: '2026-11-29' }; put(s); expect(hold()).toContain('unmet');
  });
  it('uppercase judged head matches satisfaction; cleared conditions release', () => {
    const s = valid(); s.conditions[0].satisfied[HEAD] = { note: 'green', at: '2026-11-29' }; put(s); expect(hold(7, HEAD.toUpperCase())).toBeNull();
    s.conditions[0].satisfied = {}; s.conditions[0].cleared = { reason: 'withdrawn', at: '2026-11-29' }; put(s); expect(hold()).toBeNull();
  });
  it.each(['x', '', null, HEAD + '\n'])('invalid head refuses even with no conditions: %s', head => {
    expect(enqueueConditionHold({ store: { conditions: [] }, head })).toBe('enqueue condition check: head unreadable');
  });
  it.each(['Web-Everything/Web-Everything', 'we', 'https://github.com/web-everything/web-everything.git'])('canonical repo identity: %s', repo => {
    put(valid()); expect(readEnqueueConditions(root, repo, 7).conditions).toHaveLength(1);
  });
  it('never reads a file for another PR or repository', () => {
    writeFileSync(path(8), '{'); writeFileSync(path(7, 'other/repo'), '{'); expect(readEnqueueConditions(root, REPO, 7)).toEqual({ conditions: [] });
  });
});
