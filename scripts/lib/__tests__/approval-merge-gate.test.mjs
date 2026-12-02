import { afterAll, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readGh, ProcReadError } from '../proc-read.mjs';
import { execFileSyncThrottled } from '../gh-throttle.mjs';
import { REQUIRED_SELF_PATH, approvalRequired, classifyApprovalRequired } from '../approval-merge-gate.mjs';
vi.mock('../gh-throttle.mjs', () => ({ execFileSyncThrottled: vi.fn(() => { throw new Error('unexpected host read'); }) }));
const SELF = 'scripts/settings/pr-land-ready.json', GUARD = 'scripts/settings/prototype-load.json', PLAIN = 'src/example.txt';
const BASE = 'a'.repeat(40), HEAD = 'b'.repeat(40), input = { repo: 'owner/repo', base: 'main', headSha: HEAD };
const no = { required: false, why: 'not-required' }, unknown = { required: true, why: expect.stringMatching(/^unknown: /) };
const guarded = (...paths) => ({ required: true, why: `guard-config: ${[...new Set(paths)].sort().join(', ')}` });
const row = (filename = PLAIN, status = 'modified', extra = {}) => ({ filename, status, ...extra });
const config = (paths = [GUARD]) => ({ prLandReady: { guardConfigPaths: paths } });
const envelope = (value = config()) => ({ encoding: 'base64', content: Buffer.from(JSON.stringify(value)).toString('base64') });
const fault = (stderr = 'HTTP 404', stdout = '{"message":"Not Found"}', extra = {}) => Object.assign(new Error('read failed'), { stderr, stdout, ...extra });
function wrapped(cause) { try { readGh(['api'], { exec: () => { throw cause; }, timeout: 15000 }); } catch (error) { expect(error).toBeInstanceOf(ProcReadError); return error; } throw new Error('expected ProcReadError'); }
function run(over = {}, expected = no, count = 3) {
  const responses = { resolved: { sha: BASE }, config: envelope(), tree: { truncated: false, tree: [] }, compare: { files: [row()] }, ...over };
  const gh = vi.fn(([, endpoint]) => { const value = responses[endpoint.includes('/commits/') ? 'resolved' : endpoint.includes('/contents/') ? 'config' : endpoint.includes('/git/trees/') ? 'tree' : 'compare']; if (value instanceof Error) throw value; return typeof value === 'string' ? value : JSON.stringify(value); });
  expect(classifyApprovalRequired(over.input === undefined ? input : over.input, { gh })).toEqual(expected); expect(gh).toHaveBeenCalledTimes(count); return gh;
}
it('import performs zero gh reads; the required self path is constant', () => { expect(execFileSyncThrottled).not.toHaveBeenCalled(); expect(REQUIRED_SELF_PATH).toBe(SELF); });
it.each([
  ['prototype-load.json', [row(GUARD)], [GUARD], guarded(GUARD)], ['self with empty guards', [row(SELF)], [], guarded(SELF)],
  ['deletion of self', [row(SELF, 'removed')], [], guarded(SELF)], ['renamed old guard', [row(PLAIN, 'renamed', { previous_filename: GUARD })], [GUARD], guarded(GUARD)],
  ['renamed new guard', [row(GUARD, 'renamed', { previous_filename: PLAIN })], [GUARD], guarded(GUARD)], ['unrelated files', [row()], [GUARD], no],
  ['299 files', Array.from({ length: 299 }, () => row()), [GUARD], no], ['null changedFiles', null, [], unknown], ['non-array changedFiles', {}, [], unknown],
  ['300 files', Array.from({ length: 300 }, () => row()), [], unknown], ['null row', [null], [], unknown], ['without filename', [{ status: 'modified' }], [], unknown],
  ['non-string filename', [row(42)], [], unknown], ['without status', [{ filename: PLAIN }], [], unknown], ['unknown status', [row(PLAIN, 'mystery')], [], unknown],
  ['rename without previous', [row(PLAIN, 'renamed')], [], unknown], ['copy without previous', [row(PLAIN, 'copied')], [], unknown], ['non-string previous', [row(PLAIN, 'modified', { previous_filename: 2 })], [], unknown],
  ['previous guard without rename', [row(PLAIN, 'modified', { previous_filename: GUARD })], [GUARD], guarded(GUARD)], ['copied previous guard', [row(PLAIN, 'copied', { previous_filename: GUARD })], [GUARD], guarded(GUARD)],
  ['guard then missing filename', [row(GUARD), {}], [GUARD], unknown], ['guard then malformed rename', [row(GUARD), row(PLAIN, 'renamed')], [GUARD], unknown],
  ['non-array guards', [], {}, unknown], ['empty-string guard', [], [''], unknown], ['non-string guard', [], [null], unknown],
])('%s', (_name, changedFiles, guardConfigPaths, expected) => expect(approvalRequired({ changedFiles, guardConfigPaths })).toEqual(expected));
it('fails closed on empty current or previous filenames before matching guard paths', () => {
  const malformed = [
    row(''), row('', 'renamed', { previous_filename: PLAIN }),
    row(PLAIN, 'modified', { previous_filename: '' }),
    row(PLAIN, 'renamed', { previous_filename: '' }),
    row(PLAIN, 'copied', { previous_filename: '' }),
  ];
  for (const file of malformed) {
    for (const changedFiles of [[file], [row(GUARD), file]]) {
      expect.soft(approvalRequired({ changedFiles, guardConfigPaths: [GUARD] }))
        .toEqual({ required: true, why: 'unknown: invalid file row' });
    }
  }
});
it.each(['added', 'removed', 'modified', 'renamed', 'copied', 'changed', 'unchanged'])('accepts validated %s status', status => expect(approvalRequired({ changedFiles: [row(PLAIN, status, { previous_filename: GUARD })], guardConfigPaths: [GUARD] })).toEqual(guarded(GUARD)));
it('reordered rows give sorted, deduplicated why text', () => { const files = [row(SELF), row(GUARD), row(SELF)]; for (const changedFiles of [files, [...files].reverse()]) expect(approvalRequired({ changedFiles, guardConfigPaths: [GUARD, SELF] })).toEqual(guarded(GUARD, SELF)); });
it.each([null, '', 'short', HEAD + '\n', 4])('non-40-hex head %j makes zero reads', headSha => run({ input: { ...input, headSha } }, unknown, 0));
it.each([null, '', 4, {}, '   '])('invalid base %j makes zero reads', base => run({ input: { ...input, base } }, unknown, 0));
it.each([null, undefined])('null or missing invocation %j never throws', value => run({ input: value === undefined ? {} : value }, unknown, 0));
it('missing invocation never throws', () => expect(classifyApprovalRequired()).toEqual(unknown));
it.each([{}, { sha: 'short' }, { sha: BASE + '\n' }, null, '{bad', new Error('resolve failed')])('unresolved base %j makes one call', resolved => run({ resolved }, unknown, 1));
it.each([
  ['without prLandReady', envelope({})], ['without guardConfigPaths', envelope({ prLandReady: {} })], ['non-array guards', envelope(config({}))],
  ['empty-string entry', envelope(config(['']))], ['non-string entry', envelope(config([42]))], ['parse error', '{bad'], ['decoded parse error', { encoding: 'base64', content: 'ew==' }],
  ['missing content', { encoding: 'base64' }], ['wrong encoding', { encoding: 'utf8', content: '{}' }], ['bad base64', { encoding: 'base64', content: '!!' }],
  ['read error', new Error('failed')], ['HTTP 403', fault('HTTP 403')], ['HTTP 429', fault('HTTP 429')], ['HTTP 5xx', fault('HTTP 503')],
  ['timeout', fault('', '', { code: 'ETIMEDOUT' })], ['network error', fault('', '', { code: 'ECONNRESET' })],
  ['404 other message', fault('HTTP 404', '{"message":"denied"}')], ['404 missing JSON', fault('HTTP 404', null)], ['404 malformed JSON', fault('HTTP 404', '{bad')],
])('unreadable config %s skips compare after two reads', (_name, value) => run({ config: value }, unknown, 2));
it('contents API envelope decodes; branch-side empty guards cannot authorize itself', () => { const gh = run({ compare: { files: [row(GUARD)], branchConfig: config([]) } }, guarded(GUARD)); expect(gh.mock.calls[1][0][1]).toBe(`repos/owner/repo/contents/${SELF}?ref=${BASE}`); });
it.each([
  ['tree read failure', new Error('tree denied')], ['truncated tree', { truncated: true, tree: [] }], ['tree missing', { truncated: false }],
  ['non-array tree', { truncated: false, tree: {} }], ['non-object row', { truncated: false, tree: [null] }], ['non-string path', { truncated: false, tree: [{ path: 4 }] }],
  ['truncated missing', { tree: [] }], ['truncated nonboolean', { truncated: 'false', tree: [] }], ['config listed', { truncated: false, tree: [{ path: SELF }] }],
])('404 absence unproven: %s makes three reads and no compare', (_name, tree) => run({ config: fault(), tree, compare: { files: [row(GUARD)] } }, unknown, 3));
it.each([[SELF, guarded(SELF)], [PLAIN, no]])('definitive 404 with %s makes four reads', (filename, expected) => run({ config: fault(), compare: { files: [row(filename)] } }, expected, 4));
it.each([
  ['wrapped 404 absent tree', () => wrapped(fault()), no, 4], ['wrapped 404 no stdout', () => wrapped(fault('HTTP 404', null)), unknown, 2],
  ['wrapped 404 invalid JSON', () => wrapped(fault('HTTP 404', '{bad')), unknown, 2], ['wrapped 403', () => wrapped(fault('HTTP 403')), unknown, 2],
  ['ProcReadError timeout', () => wrapped(fault('', '', { code: 'ETIMEDOUT' })), unknown, 2],
])('%s', (_name, make, expected, count) => run({ config: make() }, expected, count));
it.each([
  ['throw', new Error('compare failed')], ['non-JSON', '{bad'], ['files missing', {}], ['files non-array', { files: {} }], ['files null', { files: null }],
  ['300 files', { files: Array.from({ length: 300 }, () => row()) }], ['without filename', { files: [{}] }], ['rename without previous', { files: [row(PLAIN, 'renamed')] }],
])('unknown compare: %s', (_name, compare) => run({ compare }, unknown));
it.each([new Error('boom'), 'non-Error throw', null])('injected gh throws %j', error => { const gh = vi.fn(() => { throw error; }); expect(classifyApprovalRequired(input, { gh })).toEqual(unknown); expect(gh).toHaveBeenCalledTimes(1); });
it.each(['main', BASE, 'feature/a&b#c%d'])('base %s resolves encoded once; all requests are bounded GET reads with noMemo', base => {
  const gh = run({ input: { ...input, base }, config: fault() }, no, 4), endpoints = [`commits/${encodeURIComponent(base)}`, `contents/${SELF}?ref=${BASE}`, `git/trees/${BASE}?recursive=1`, `compare/${BASE}...${HEAD}`];
  expect(decodeURIComponent(endpoints[0].slice(8))).toBe(base); expect(gh.mock.calls).toEqual(endpoints.map(endpoint => [['api', `repos/owner/repo/${endpoint}`, '--method', 'GET'], { timeout: 15000, maxBuffer: 4 * 1024 * 1024, throttle: { noMemo: true } }]));
});
it('base moving after resolution cannot change the snapshot; valid config makes three reads', () => {
  let live = BASE; const gh = vi.fn(([, endpoint]) => { if (endpoint === 'repos/owner/repo/commits/main') { const sha = live; live = HEAD; return JSON.stringify({ sha }); } if (endpoint === `repos/owner/repo/contents/${SELF}?ref=${BASE}`) return JSON.stringify(envelope()); if (endpoint === `repos/owner/repo/compare/${BASE}...${HEAD}`) return '{"files":[]}'; throw new Error('unexpected moving-base request'); });
  expect(classifyApprovalRequired(input, { gh })).toEqual(no); expect(gh).toHaveBeenCalledTimes(3); expect(live).toBe(HEAD);
});
it('timeout expiry through the real process reader returns required and stops', () => {
  const fakeExec = vi.fn(() => { throw fault('', '', { code: 'ETIMEDOUT' }); });
  expect(classifyApprovalRequired(input, { gh: (args, opts) => readGh(args, { ...opts, exec: fakeExec }) })).toEqual(unknown);
  expect(fakeExec).toHaveBeenCalledTimes(1);
  expect(fakeExec.mock.calls[0][2].timeout).toBe(15000);
});
it.each([fault('HTTP 404', '{"message":"Not Found"}', { code: 'ETIMEDOUT' }), wrapped(fault('HTTP 404', '{"message":"Not Found"}', { code: 'ENOBUFS' })), wrapped(fault('HTTP 404', '{"message":"Not Found"}', { code: 'ETIMEDOUT' }))])('timeout or incomplete process output cannot prove absence: %j', config => run({ config }, unknown, 2));
it('a non-stringifiable compare throw never escapes the fail-closed boundary', () => {
  const gh = vi.fn().mockReturnValueOnce(JSON.stringify({ sha: BASE })).mockReturnValueOnce(JSON.stringify(envelope())).mockImplementationOnce(() => { throw Object.create(null); }); expect(classifyApprovalRequired(input, { gh })).toEqual(unknown); expect(gh).toHaveBeenCalledTimes(3);
});
it.each([undefined, null, 'owner/repo?ref=other', 'owner/repo\n'])('invalid repo %j makes zero reads', repo => run({ input: { ...input, repo } }, unknown, 0));
it('wrapped 404 with absent cause.stdout is unknown', () => run({ config: wrapped(fault('HTTP 404', null, { stdout: undefined })) }, unknown, 2));
it('malformed tree row without path cannot prove absence', () => run({ config: fault(), tree: { truncated: false, tree: [{}] } }, unknown, 3));
it('contents envelope allows GitHub base64 line breaks', () => { const value = envelope(); value.content = value.content.match(/.{1,12}/g).join('\n') + '\n'; run({ config: value }); });
const dirs = []; afterAll(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });
it.each([['short', [], unknown], [HEAD, [row()], no], [HEAD, [row(GUARD)], guarded(GUARD)]])('CLI prints JSON for head %s and files %j from an isolated cwd', (head, files, expected) => {
  const dir = mkdtempSync(join(tmpdir(), 'approval-cli-')); dirs.push(dir);
  writeFileSync(join(dir, 'loader.mjs'), "export function resolve(s,c,next) { return s === './proc-read.mjs' ? {url: new URL('./reader.mjs', import.meta.url).href, shortCircuit:true} : next(s,c); }");
  writeFileSync(join(dir, 'reader.mjs'), `const responses = ${JSON.stringify([{ sha: BASE }, envelope(), { files }])}; export function readGh(args, opts) { if (opts.timeout !== 15000 || !opts.throttle.noMemo || args[3] !== 'GET') throw Error('invalid read'); return JSON.stringify(responses.shift()); }`);
  const script = join(dirname(fileURLToPath(import.meta.url)), '../approval-merge-gate.mjs');
  const stdout = execFileSync(process.execPath, ['--experimental-loader', join(dir, 'loader.mjs'), script, '--repo', input.repo, '--base', 'main', '--head', head], { cwd: dir, env: { PATH: dirname(process.execPath), HOME: dir, TMPDIR: dir, NODE_NO_WARNINGS: '1' }, timeout: 10000, maxBuffer: 65536, encoding: 'utf8' });
  expect(JSON.parse(stdout)).toEqual(expected);
});
