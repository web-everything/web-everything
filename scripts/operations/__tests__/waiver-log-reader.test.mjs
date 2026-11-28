import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { scanWaiverRequests, withdrawnRevocations, waiverRequestPath, storePath } from '../ruled-weakened-store.mjs';
import { loadRuledWeakened } from '../prototype-load-io.mjs';
import { runPlan } from '../rewaive-plan.mjs';
import * as waiverLogRepair from '../waiver-log-repair.mjs';
import { QUESTION_HASH } from '../codex-audit.mjs';
import { AUDIT_SETTINGS_PATH } from '../codex-audit-io.mjs';

const REF = 'lane/x', OTHER = 'lane/other', SHA = 'a'.repeat(40), TIP = 'b'.repeat(40);
const AT = '2026-11-24T10:00:00Z', FUTURE = '2099-01-01T00:00:00Z';
const entry = (over = {}) => ({ ref: REF, sha: SHA, ruling: 'R1085', findings: ['a.mjs:10 weak'],
  at: AT, actor: 'operator', quote: 'approved', ...over });
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function fixture(body = '') {
  const root = mkdtempSync(join(tmpdir(), 'waiver-reader-'));
  roots.push(root);
  const env = { HOME: root, WE_PLATFORM_PREFERENCES_FILE: join(root, 'preferences.json') };
  const log = waiverRequestPath(env), store = storePath(env), repo = join(root, 'repo');
  mkdirSync(dirname(log), { recursive: true });
  mkdirSync(dirname(store), { recursive: true });
  mkdirSync(repo);
  writeFileSync(log, body);
  writeFileSync(store, JSON.stringify(entry()) + '\n');
  writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
  const read = (path, encoding) => {
    if (path === AUDIT_SETTINGS_PATH) return '{}';
    if (!path.startsWith(root + '/')) throw Error('unexpected read outside fixture');
    return readFileSync(path, encoding);
  };
  const warnings = [], unrelated = [];
  const reader = (options = {}) => withdrawnRevocations({ env, fs: { readFileSync: read },
    warn: m => warnings.push(m), warnOther: m => unrelated.push(m), ...options });
  const exec = (command, args, options) => {
    if (command !== 'git') throw Error('unexpected process');
    if (args[0] === '-C' && args[1] === repo && args.slice(2).join(' ') === 'rev-parse --absolute-git-dir') return join(repo, '.git');
    if (options.cwd !== repo) throw Error('unexpected cwd');
    if (args.join(' ') === `ls-remote origin refs/heads/${REF}`) return `${TIP}\trefs/heads/${REF}\n`;
    if (args[0] === 'fetch') return ''; // Injected only: no network or subprocess.
    if (args.join(' ') === `rev-parse --verify --end-of-options ${TIP}^{commit}`) return TIP;
    if (args.join(' ') === `rev-list --first-parent --max-count=9 ${TIP}`) return `${TIP}\n${SHA}`;
    if (args.join(' ') === `rev-list --merges ${SHA}..${TIP}`) return '';
    throw Error('unexpected git query');
  };
  const plan = (options = {}) => runPlan({ repo, ref: REF, env, exec, readFile: read,
    loadRecords: () => [{ head: SHA, base: 'c'.repeat(40), questionHash: QUESTION_HASH, at: AT,
      verdict: 'WEAKENED', findings: entry().findings }], baseOk: () => true, ...options });
  return { root, env, log, reader, plan, warnings, unrelated, read };
}
const json = value => JSON.stringify(value);

describe('narrowed waiver-log reader', () => {
  it('deferred-waiver-log-repair-exposes-no-writer-or-operation', () => {
    expect(Object.keys(waiverLogRepair)).toEqual([]);
  });
  it('damaged-withdrawal-null-sha-null-ruling-blocks-its-ref', () => {
    const body = json({ ref: REF, sha: null, ruling: null });
    expect(scanWaiverRequests(body)[0]).toMatchObject({ class: 'C', ref: REF });
    const f = fixture(body), revoked = f.reader();
    expect(revoked(entry({ sha: TIP, at: FUTURE }))).toBe(true);
    expect(revoked(entry({ ref: OTHER }))).toBe(false);
    expect(f.plan()).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 1.*class C/) });
  });
  it.each([null, undefined])('unruled-request-with-hex-sha-null-ruling-stays-B-and-plans: %s', ruling => {
    const body = json({ ref: REF, sha: SHA, ruling, extra: { free: true } });
    expect(scanWaiverRequests(body)[0].class).toBe('B');
    expect(fixture(body).plan()).toMatchObject({ state: 'audit-needed' });
  });
  it.each([undefined, null, '', 'not-a-date'])('invalid-at-withdrawal-revokes-indefinitely: %s', at => {
    // Indefinite revocation outranks dated revocations in either encounter order.
    const indefinite = { ref: REF, sha: SHA, withdrawn: true, at };
    const dated = { ...indefinite, at: AT };
    for (const rows of [[indefinite, dated], [dated, indefinite]]) {
      expect(fixture(rows.map(json).join('\n')).reader()(entry({ at: FUTURE }))).toBe(true);
    }
  });
  it('dated-withdrawals-accumulate-by-maximum-time', () => {
    const row = at => ({ ref: REF, sha: SHA, ruling: 'WITHDRAWN', at });
    for (const rows of [[row(AT), row(FUTURE)], [row(FUTURE), row(AT)]]) {
      const revoked = fixture(rows.map(json).join('\n')).reader();
      expect(revoked(entry({ at: FUTURE }))).toBe(true);
      expect(revoked(entry({ at: '2100-01-01T00:00:00Z' }))).toBe(false);
    }
  });
  it('later-B-record-never-clears-revocation', () => {
    const f = fixture([json({ ref: REF, sha: SHA, ruling: 'WITHDRAWN' }), json(entry({ at: FUTURE }))].join('\n'));
    expect(f.reader()(entry({ at: FUTURE }))).toBe(true);
    expect(f.plan()).toMatchObject({ state: 'refuse', reason: 'basis-not-waived' });
  });
  it('markerless-well-formed-request-with-bad-ref-is-ignored', () => {
    const body = json({ ref: 'PR 7079', sha: SHA, ruling: null });
    expect(scanWaiverRequests(body)[0].class).toBe('B');
    expect(fixture(body).plan().state).toBe('audit-needed');
  });
  it.each([{}, { ref: '' }, { ref: null }, { ref: 2 }, []])('unattributable-markerless-record-blocks-all: %j', row => {
    const f = fixture(json(row));
    expect(scanWaiverRequests(json(row))[0].class).toBe('D');
    expect(f.reader()(entry({ ref: OTHER }))).toBe(true);
  });
  it.each([{ sha: null }, { sha: undefined }, { sha: 'short' }, { sha: SHA + '\n' },
    { ruling: [] }, { ruling: {} }, { ruling: 2 }, { ruling: true }])('damaged-markerless-request-is-C: %j', over => {
    const body = json({ ref: `refs/heads/${REF} (description)`, sha: SHA, ruling: null, ...over });
    expect(scanWaiverRequests(body)[0]).toMatchObject({ class: 'C', ref: REF });
    const f = fixture(body);
    expect(f.reader()(entry({ ref: `refs/heads/${REF}` }))).toBe(true);
    expect(f.reader()(entry({ ref: OTHER }))).toBe(false);
  });
  it('rejoin-never-swallows-an-intact-object', () => {
    const body = '{"ref":"lane/other","reason":"a\n{}\nb"}';
    expect(scanWaiverRequests(body)[0]).toMatchObject({ class: 'D', line: 1, endLine: 3 });
    expect(fixture(body).plan()).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/lines 1-3.*class D/) });
  });
  it.each(['[]', '[1, true, null]', '0', '-12.5', '1e3', 'true', 'false', 'null'])(
    'rejoin-never-swallows-any-standalone-JSON-value: %s', value => {
      // Exercise both interior positions within the four-physical-line bound.
      for (const prefix of ['a', 'a\nfragment']) {
        const body = `{"ref":"${OTHER}","reason":"${prefix}\n ${value} \r\nb"}`;
        const endLine = body.split('\n').length;
        expect(scanWaiverRequests(body)).toMatchObject([{ class: 'D', line: 1, endLine }]);
        const f = fixture(body), revoked = f.reader({ scopeRef: REF });
        expect(revoked(entry({ at: FUTURE }))).toBe(true);
        expect(revoked(entry({ ref: OTHER, sha: TIP, at: FUTURE }))).toBe(true);
        expect(f.unrelated).toEqual([]);
        expect(f.warnings).toEqual([expect.stringMatching(/class D/)]);
        expect(f.plan()).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/class D/) });
      }
    });
  it.each(['"string"', '""'])(
    'standalone-JSON-string-between-fragments-remains-blocking: %s', value => {
      const body = `{"ref":"${OTHER}","reason":"a\n${value}\nb"}`;
      expect(scanWaiverRequests(body).every(record => record.class === 'D')).toBe(true);
      expect(fixture(body).plan()).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/class D/) });
    });
  it('framing-skips-blanks-and-counts-rejoined-records-once', () => {
    const body = '\r\n' + json(entry()) + '\r\n\n{"ref":"lane/other","reason":"a\r\nb"}\r\n';
    expect(scanWaiverRequests(body)).toMatchObject([
      { class: 'B', line: 2, endLine: 2 }, { class: 'C', line: 4, endLine: 5 },
    ]);
  });
  it.each(['lane//x', 'lane/x.lock', 'lane/x/', 'PR 7079'])('invalid-planned-or-waiver-ref-is-refused: %s', ref => {
    const f = fixture();
    expect(f.plan({ ref })).toMatchObject({ state: 'refuse', reason: 'bad-ref' });
    expect(f.reader()(entry({ ref }))).toBe(true);
  });
  it('missing-log-blocks-all-and-names-path', () => {
    const f = fixture();
    rmSync(f.log);
    const revoked = f.reader();
    expect(revoked(entry())).toBe(true);
    expect(revoked(entry({ ref: OTHER }))).toBe(true);
    expect(f.warnings).toEqual([expect.stringMatching(/handoff\/waiver-requests\.jsonl.*ENOENT/)]);
    expect(f.plan()).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/handoff\/waiver-requests\.jsonl.*ENOENT/) });
    expect(loadRuledWeakened({ env: f.env, fs: { readFileSync: f.read }, platform: [entry()], tool: [entry()], warn: () => {} })).toEqual([]);
  });
  it('unreadable-log-blocks-all', () => {
    const f = fixture();
    const revoked = f.reader({ fs: { readFileSync: () => { throw Object.assign(Error('PRIVATE_PAYLOAD'), { code: 'EACCES' }); } } });
    expect(revoked(entry())).toBe(true);
    expect(f.warnings).toEqual([expect.stringMatching(/handoff\/waiver-requests\.jsonl.*EACCES/)]);
    expect(f.warnings.join()).not.toContain('PRIVATE_PAYLOAD');
  });
  it('refusal-never-leaks-contents', () => {
    const f = fixture('{"secret":"PRIVATE_PAYLOAD","ref":"lane/private","sha":');
    expect(f.plan()).toMatchObject({ state: 'refuse', detail: expect.stringMatching(/line 1.*class D/) });
    expect(json(f.plan())).not.toMatch(/PRIVATE_PAYLOAD|lane\/private/);
  });
  it('no-later-class-clears-a-C-or-D-block', () => {
    for (const damage of [json({ ref: REF, sha: null, ruling: null }), '{truncated']) {
      const f = fixture([damage, json({ ref: REF, sha: SHA, withdrawn: true, at: AT }), json(entry({ at: FUTURE }))].join('\n'));
      expect(f.reader()(entry({ at: FUTURE }))).toBe(true);
    }
  });
});
