import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { URL as NodeURL, pathToFileURL } from 'node:url';
import * as marks from '../standing-ruling-mark.mjs';
import * as io from '../standing-ruling-io.mjs';
import * as authors from '../../lib/marker-authorship.mjs';
import { planRedTeamRuling } from '../../operations/record-red-team-ruling.mjs';
vi.mock('../../lib/settings-files.mjs', async original => ({ ...await original(), readSettings: () => ({}), readDeclaredSettings: () => ({}) }));
vi.mock('../../lib/policy-cascade.mjs', async original => ({ ...await original(), platformPreference: () => undefined,
  readPlatformPreferences: () => ({ prefs: {}, errors: [] }) }));

const repo = 'web-everything/web-everything', actor = 'orchestrator:r1035', at = '2026-12-12T10:00:00Z';
const marker = '🧭 standing ruling — delegated ruling preview';
const record = (over = {}) => ({ version: 1, kind: 'ruling-preview', scope: 'preview-only', delegate: 'orchestrator', actor,
  ops: ['record-red-team-ruling'], repos: [repo], ruledAt: at, confirmedAt: at, ...over });
const body = (over = {}) => `${marker}\n\n<!-- standing-ruling: ${JSON.stringify(record(over))} -->`;
const issue = (over = {}) => ({ number: 6000, state: 'OPEN', repository: { nameWithOwner: repo }, author: { login: 'chalbert', __typename: 'User', databaseId: 760299 },
  lastEditedAt: null, editor: null, body: body(), ...over });
const verify = (value) => { expect(marks.verifyPreviewDelegation).toBeTypeOf('function'); return marks.verifyPreviewDelegation(value, { repo }); };
const refuses = previewDelegation => expect(() => planRedTeamRuling({ previewDelegation }, { repo, actor, preview: true }))
  .toThrow('no recorded preview delegation');
const read = (options) => { expect(io.readPreviewDelegation).toBeTypeOf('function'); return io.readPreviewDelegation(repo, { env: {}, ...options }); };

describe('delegated preview record', () => {
  it('delegated preview: D4 rejects a closed record issue', () => {
    const invalid = verify(issue({ state: 'CLOSED' })); expect(invalid.ok).toBe(false); refuses(invalid);
  });
  it('delegated preview: D5 rejects an author outside the source operator list', () => {
    expect(Object.isFrozen(authors.SOURCE_OPERATOR_LOGINS)).toBe(true);
    expect(verify(issue({ author: { login: 'forged', __typename: 'User', databaseId: 1 } })).ok).toBe(false);
  });
  it('a source operator login without the account number, or with another account, delegates nothing', () => {
    for (const author of [{ login: 'chalbert' }, { login: 'chalbert', __typename: 'User', databaseId: 1 }])
      expect(verify(issue({ author })).ok).toBe(false);
  });
  it('delegated preview: D6 rejects any edit metadata', () => {
    for (const metadata of [{ lastEditedAt: at, editor: { login: 'chalbert' } }, { lastEditedAt: at, editor: { login: 'forged' } },
      { lastEditedAt: null, editor: { login: 'chalbert' } }, { lastEditedAt: at, editor: null }]) expect(verify(issue(metadata)).ok).toBe(false);
    for (const key of ['lastEditedAt', 'editor']) { const value = issue(); delete value[key]; expect(verify(value).ok).toBe(false); }
  });
  it('delegated preview: D7 rejects card-only and exit-continue bodies', () => {
    for (const make of [marks.buildStandingRulingBody, marks.buildExitContinueRulingBody])
      expect(verify(issue({ body: make({ repos: [repo], ruledAt: '2026-12-11', confirmedAt: '2026-12-12', words: 'ruling' }) })).ok).toBe(false);
    for (const kind of ['auto-round-grant', 'exit-continue']) expect(verify(issue({ body: body({ kind }) })).ok).toBe(false);
    expect(marks.verifyStandingRuling(issue(), { repo }).ok).toBe(false); expect(marks.verifyExitContinueRuling(issue(), { repo }).ok).toBe(false);
  });
  it('delegated preview: D9 rejects mismatched record fields', () => {
    for (const fields of [{ delegate: 'builder' }, { actor: 'agent' }, { scope: 'write' }, { ops: ['another-op'] }])
      expect(verify(issue({ body: body(fields) })).ok).toBe(false);
    for (const text of [body() + '\n' + body(), 'prefix\n' + body(), body() + '\nx'.repeat(65536)]) expect(verify(issue({ body: text })).ok).toBe(false);
  });
  it('delegated preview: D13 fails closed on a read error', () => {
    const log = vi.fn();
    expect(read({ readIssues: () => { throw new Error('ghp_123456789secret'); }, log })).toBeNull();
    expect(log).toHaveBeenCalledTimes(1); expect(log.mock.calls[0][0]).toContain('[redacted]'); expect(log.mock.calls[0][0]).not.toContain('123456789secret'); refuses(null);
  });
  it('delegated preview: D13 refuses incomplete issue pagination', () => {
    for (const pageInfo of [undefined, null, {}, { hasNextPage: null }, { hasNextPage: 'false' }]) {
      const gh = vi.fn(() => JSON.stringify({ data: { repository: { issues: { nodes: [issue()], pageInfo } } } })), log = vi.fn();
      expect(read({ readIssues: slug => io.readOperatorIssues(slug, { gh }), log })).toBeNull(); expect(log).toHaveBeenCalledTimes(1);
    }
    const gh = vi.fn(() => JSON.stringify({ data: { repository: { issues: { nodes: [issue()], pageInfo: { hasNextPage: false } } } } }));
    expect(read({ readIssues: slug => io.readOperatorIssues(slug, { gh }), log: vi.fn() })).toMatchObject({ ok: true, repos: [repo] });
    for (const field of ['repository{nameWithOwner}', 'lastEditedAt', 'editor{__typename login ... on User{databaseId}}']) expect(gh.mock.calls[0][0].join(' ')).toContain(field);
  });
  it('delegated preview: D15 fails closed on an env override', () => {
    for (const value of ['forged', '']) {
      const readIssues = vi.fn(() => [issue({ author: { login: 'forged' } })]), log = vi.fn();
      const result = read({ env: { WE_OPERATOR_LOGINS: value }, readIssues, log });
      expect(result).toBeNull(); expect(readIssues).not.toHaveBeenCalled(); expect(log).toHaveBeenCalledTimes(1); refuses(result);
    }
    for (const env of [null, [], 'unreadable']) {
      const readIssues = vi.fn(() => [issue()]), log = vi.fn();
      expect(read({ env, readIssues, log })).toBeNull(); expect(readIssues).not.toHaveBeenCalled(); expect(log).toHaveBeenCalledTimes(1);
    }
  });
  it('delegated preview: D16 rejects bad version, JSON or dates', () => {
    for (const fields of [{ version: 2 }, ...['ruledAt', 'confirmedAt'].flatMap(key => [undefined, 'yesterday', '2026-02-30T10:00:00Z', '2026-12-12'].map(value => ({ [key]: value })))])
      expect(verify(issue({ body: body(fields) })).ok).toBe(false);
    expect(verify(issue({ body: `${marker}\n<!-- standing-ruling: { -->` })).ok).toBe(false);
  });
  it('delegated preview: D17 rejects bad repos or ops shapes', () => {
    for (const fields of [{ repos: repo }, { repos: [42] }, { repos: [] }, { repos: ['other/repo'] },
      { ops: ['record-red-team-ruling', 'another-op'] }, { ops: [] }, { ops: ['another-op'] }, { ops: 'record-red-team-ruling' }])
      expect(verify(issue({ body: body(fields) })).ok).toBe(false);
  });
  it('delegated preview: D18 reads again on every call', () => {
    const readIssues = vi.fn().mockReturnValueOnce([issue()]).mockReturnValueOnce([issue({ state: 'CLOSED' })]), log = vi.fn();
    expect(read({ readIssues, log })).toMatchObject({ ok: true, repos: [repo] }); expect(read({ readIssues, log })).toBeNull();
    expect(readIssues.mock.calls).toEqual([[repo], [repo]]); expect(log).toHaveBeenCalledTimes(1);
    for (const invalid of [null, {}, [issue({ state: 'CLOSED' })]]) expect(read({ readIssues: () => invalid, log })).toBeNull();
  });
  it('delegated preview: D19 rejects an issue from another repository', () => {
    for (const repository of [undefined, { nameWithOwner: 'other/repo' }]) expect(verify(issue({ repository })).ok).toBe(false);
  });
  it('delegated preview: D20 fails closed after an overridden import', () => {
    const root = mkdtempSync(join(tmpdir(), 'delegated-preview-import-'));
    const loader = join(root, 'isolate.mjs');
    writeFileSync(loader, `export async function load(url, context, next) {
      if (url.endsWith('/settings-files.mjs')) return {format:'module',shortCircuit:true,source:
        'export * from '+JSON.stringify(url+'?fixture')+';export const readSettings=()=>({});export const readDeclaredSettings=()=>({});'};
      if (url.endsWith('/policy-cascade.mjs')) return {format:'module',shortCircuit:true,source:
        'export * from '+JSON.stringify(url+'?fixture')+';export const platformPreference=()=>undefined;export const readPlatformPreferences=()=>({prefs:{},errors:[]});'};
      return next(url, context);
    }`);
    const code = `const a=await import(${JSON.stringify(new NodeURL('../../lib/marker-authorship.mjs', import.meta.url).href)});
      const m=await import(${JSON.stringify(new NodeURL('../standing-ruling-mark.mjs', import.meta.url).href)});
      const io=await import(${JSON.stringify(new NodeURL('../standing-ruling-io.mjs', import.meta.url).href)});
      let calls=0, logs=[];const result=io.readPreviewDelegation(${JSON.stringify(repo)},{env:{},readIssues:()=>{calls++;return []},log:s=>logs.push(s)});
      const valid=m.verifyPreviewDelegation(${JSON.stringify(issue({ author: { login: 'forged' } }))},{repo:${JSON.stringify(repo)}});
      console.log(JSON.stringify({result,calls,logs,valid,overridden:a.OPERATOR_LOGINS_ENV_OVERRIDDEN,operators:a.OPERATOR_LOGINS}));`;
    try {
      for (const override of ['forged', '']) {
        const out = JSON.parse(execFileSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(`import {register} from 'node:module';register(${JSON.stringify(pathToFileURL(loader).href)},${JSON.stringify(pathToFileURL(root + '/').href)});`)}`,
          '--input-type=module', '-e', code], { cwd: root, env: { WE_OPERATOR_LOGINS: override }, encoding: 'utf8', timeout: 10000, maxBuffer: 65536, stdio: ['ignore', 'pipe', 'pipe'] }));
        expect(out).toMatchObject({ result: null, calls: 0, valid: { ok: false }, overridden: true }); expect(out.logs).toHaveLength(1);
        expect(out.operators).toEqual([override || 'chalbert']);
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('delegated preview: A3 picks the valid record over a newer invalid one', () => {
    expect(marks.pickPreviewDelegation).toBeTypeOf('function');
    expect(marks.pickPreviewDelegation([issue({ number: 6001, state: 'CLOSED' }), issue()], { repo })).toMatchObject({ ok: true, id: `${repo}#6000`, repos: [repo] });
  });
});
