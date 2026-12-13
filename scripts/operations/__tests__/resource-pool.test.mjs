// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RESOURCE_POOL_OP, resourcePoolOperation, renderResourcePool, finishResourcePool, digestLine } from '../resource-pool.mjs';
import { collectResourcePool, appendShadowRows } from '../../lib/resource-pool-io.mjs';
import { POOL_DEFAULTS } from '../../lib/resource-pool.mjs';
import * as bindings from '../operation-bindings.mjs';
import * as runner from '../run.mjs';
import { runOperationCli } from '../cli-adapter.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { handleOperationRequest } from '../http-adapter.mjs';

// A configurable namespace lets spies observe the real collector's named fs imports.
vi.mock('node:fs', async importOriginal => ({ ...await importOriginal() }));
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal();
  const refuse = () => { throw Error('unexpected host process in resource-pool test'); };
  return { ...actual, exec: refuse, execSync: refuse, execFile: refuse, execFileSync: refuse,
    spawn: refuse, spawnSync: refuse, fork: refuse };
});

const NOW = 2_000;
let coord;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  coord = fs.mkdtempSync(join(tmpdir(), 'resource-pool-operation-'));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  fs.rmSync(coord, { recursive: true, force: true });
});

const row = (overrides = {}) => ({ kind: 'review', class: 2, poolDecision: 'hold',
  legacyDecision: 'grant', reason: 'builder floor', unknown: false, ...overrides });
const report = (overrides = {}) => ({ mode: 'shadow', configuredMode: 'shadow', unknown: false,
  digest: 'pool wiring digest', settings: { provenance: 'fixture' }, sources: [], summary: {}, holders: [],
  rows: ['review', 'redTeam', 'fix'].map(kind => row({ kind, class: kind === 'fix' ? 3 : 2 })), ...overrides });
const comparisonLines = text => text.split('\n').filter(line => /^  .* C.*: pool /.test(line));
const textFor = rows => renderResourcePool(report({ rows }));
const resolveFixture = ({ collect = () => report(), log = () => true, cli = false } = {}) =>
  bindings.resolveOperation(RESOURCE_POOL_OP, { collect, log, cli });
const request = (resolved, suffix, callLog) => handleOperationRequest({
  method: 'GET', url: `/operations/resource-pool${suffix}`,
}, { resolve: name => { expect(name).toBe(RESOURCE_POOL_OP); return resolved; },
  names: () => [RESOURCE_POOL_OP], newRunId: () => 'pool-http', callLog });
const cliRun = (resolved, json) => runOperationCli({ ...resolved, argv: json ? ['--json'] : [],
  store: createMemoryRunStore(), newRunId: () => 'pool-cli' });

it("text output shows each kind's pool decision, legacy decision and reason", () => {
  const result = finishResourcePool({ log: () => true })({ run: { verdict: report() }, code: 0, json: false });
  expect(result.code).toBe(0);
  const text = result.lines.join('\n');
  expect(text).toContain('comparisons (shadow; legacy stays authoritative):');
  expect(comparisonLines(text)).toEqual([
    '  review C2: pool hold · legacy grant · builder floor · DISAGREE',
    '  redTeam C2: pool hold · legacy grant · builder floor · DISAGREE',
    '  fix C3: pool hold · legacy grant · builder floor · DISAGREE',
  ]);
});

it.each([
  { poolDecision: 'grant', legacyDecision: 'grant', unknown: false },
  { poolDecision: 'hold', legacyDecision: 'unknown', unknown: true },
  { poolDecision: 'unknown', legacyDecision: 'grant', unknown: true },
])('agreeing and unknown rows print without DISAGREE: %j', fields => {
  const text = textFor([row(fields)]);
  expect(comparisonLines(text)).toEqual([
    `  review C2: pool ${fields.poolDecision} · legacy ${fields.legacyDecision} · builder floor${fields.unknown ? ' · unknown' : ''}`,
  ]);
  expect(text).not.toContain(' · DISAGREE');
});

it('legacy unknown suppresses DISAGREE', () => {
  const text = textFor([row({ poolDecision: 'grant', legacyDecision: 'unknown', unknown: false })]);
  expect(comparisonLines(text)).toEqual(['  review C2: pool grant · legacy unknown · builder floor']);
  expect(text).not.toContain(' · DISAGREE');
  expect(text).not.toContain(' · unknown');
});

it.each([undefined, null, [], {}])('missing, null, empty or object rows print comparisons: none (UNKNOWN): %j', rows => {
  const text = textFor(rows);
  expect(text).toContain('comparisons (shadow; legacy stays authoritative):\n  comparisons: none (UNKNOWN)');
  expect(comparisonLines(text)).toEqual([]);
});

it('control characters in the reason are cleaned', () => {
  expect(comparisonLines(textFor([row({ reason: 'a\u001b[31mb\nc' })])))
    .toEqual(['  review C2: pool hold · legacy grant · a [31mb c · DISAGREE']);
});

it.each(['kind', 'class', 'poolDecision', 'legacyDecision', 'reason'])(
  'control characters in every rendered field are cleaned: %s', field => {
    const fields = row({ [field]: 'x\u001by\nz' });
    const text = textFor([fields]);
    const lines = text.split('\n');
    expect(lines.some(line => line.includes('\u001b'))).toBe(false);
    expect(lines.filter(line => line.includes('x y z'))).toHaveLength(1);
    expect(comparisonLines(text)).toEqual([
      `  ${field === 'kind' ? 'x y z' : fields.kind} C${field === 'class' ? 'x y z' : fields.class}: pool ${field === 'poolDecision' ? 'x y z' : fields.poolDecision} · legacy ${field === 'legacyDecision' ? 'x y z' : fields.legacyDecision} · ${field === 'reason' ? 'x y z' : fields.reason} · DISAGREE`,
    ]);
  },
);

it('literal backslashes in a reason are preserved', () => {
  const reason = String.raw`a\nb\x1b`;
  expect(comparisonLines(textFor([row({ reason })])))
    .toEqual([`  review C2: pool hold · legacy grant · ${reason} · DISAGREE`]);
});

it('resource-pool is registered in the shared bindings', async () => {
  const value = report(), collect = vi.fn(() => value);
  const resolved = resolveFixture({ collect });
  expect(resolved.declaration.name).toBe('resource-pool');
  expect(runner.OPERATIONS['resource-pool']).toBe(bindings.OPERATIONS['resource-pool']);
  expect(runner.resolveOperation).toBe(bindings.resolveOperation);
  expect(collect).not.toHaveBeenCalled();
  const throughRunner = runner.resolveOperation('resource-pool', { collect, log: () => true });
  expect(throughRunner.declaration.name).toBe(resolved.declaration.name);
  expect((await cliRun(throughRunner, true)).run.verdict).toEqual(value);
  expect(collect).toHaveBeenCalledTimes(1);
});

it('a GET through the http adapter returns the report and never calls the shadow log sink', async () => {
  const value = report(), collect = vi.fn(() => value), log = vi.fn(() => true);
  const resolved = resolveFixture({ collect, log });
  const finish = vi.spyOn(resolved, 'finish'), telemetry = vi.fn();
  const response = await request(resolved, '/run', { append: telemetry });
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ verdict: value, status: 'complete', persisted: false });
  expect(response.body.verdict.rows).toHaveLength(3);
  expect(collect).toHaveBeenCalledTimes(1);
  expect(finish).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
  expect(telemetry).toHaveBeenCalledTimes(1);
  expect(telemetry).toHaveBeenCalledWith({ operation: RESOURCE_POOL_OP, callerKind: 'http',
    source: { stopped: 'complete', error: null, pending: null, verdict: value } });
});

// Snapshot only the disposable fixture, including names and exact bytes.
function treeSnapshot(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    .map(entry => [entry.name, entry.isDirectory() ? treeSnapshot(join(dir, entry.name))
      : fs.readFileSync(join(dir, entry.name)).toString('base64')]);
}
function realCollector() {
  return collectResourcePool({ coord, env: {}, nowMs: NOW, host: 'fixture-host', paths: {},
    settings: { value: structuredClone(POOL_DEFAULTS), configuredMode: 'shadow', unknown: false, provenance: 'fixture' },
    readSource: source => ({ source, ok: true, holders: [],
      ...(source === 'snapshot' ? { budget: { unknown: false, units: 8 } } : {}) }),
    legacy: () => ({ verdict: 'admit', unknown: false }),
  });
}

it('GETs with the real collector write nothing to the shadow ledger', async () => {
  fs.mkdirSync(join(coord, 'resource'));
  fs.writeFileSync(join(coord, 'resource', 'sentinel'), 'fixture bytes\n');
  const before = treeSnapshot(coord);
  const resolved = resolveFixture({ collect: realCollector,
    log: (rows, options) => appendShadowRows(rows, { ...options, coord, env: {} }) });
  const telemetry = vi.fn();
  const writes = ['writeFileSync', 'appendFileSync', 'renameSync', 'mkdirSync'].map(name => vi.spyOn(fs, name));
  const describe = await request(resolved, '', { append: telemetry });
  expect(describe.status).toBe(200);
  expect(telemetry).not.toHaveBeenCalled();
  const run = await request(resolved, '/run', { append: telemetry });
  expect(run.status).toBe(200);
  expect(run.body.verdict).toMatchObject({ mode: 'shadow', unknown: false });
  expect(run.body.verdict.rows.map(r => r.kind)).toEqual(['review', 'redTeam', 'fix']);
  expect(telemetry).toHaveBeenCalledTimes(1);
  expect(telemetry).toHaveBeenCalledWith(expect.objectContaining({ operation: RESOURCE_POOL_OP, callerKind: 'http' }));
  for (const write of writes) expect(write).not.toHaveBeenCalled();
  expect(treeSnapshot(coord)).toEqual(before);
  expect(fs.existsSync(join(coord, 'resource', 'pool-shadow.jsonl'))).toBe(false);
});

it.each([false, true])('CLI appends once per run through the finish hook (json=%s)', async json => {
  const value = report(), collect = vi.fn(() => value), log = vi.fn(() => true);
  const resolved = resolveFixture({ collect, log, cli: true });
  const outcome = await cliRun(resolved, json);
  expect(outcome.code).toBe(0);
  expect(collect).toHaveBeenCalledTimes(1);
  expect(log).not.toHaveBeenCalled();
  const result = resolved.finish({ ...outcome, json });
  expect(result.code).toBe(0);
  expect(log).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledWith(value.rows, { mode: 'shadow' });
  if (json) expect(JSON.parse(result.lines.join('\n')).verdict.rows).toEqual(value.rows);
  else expect(result.lines).toEqual([renderResourcePool(value)]);
});

it('CLI finish persists exactly the real collector rows in the fixture ledger', async () => {
  const resolved = resolveFixture({ collect: realCollector, cli: true,
    log: (rows, options) => appendShadowRows(rows, { ...options, coord, env: {} }) });
  const outcome = await cliRun(resolved, true);
  expect(fs.existsSync(join(coord, 'resource', 'pool-shadow.jsonl'))).toBe(false);
  expect(resolved.finish({ ...outcome, json: true }).code).toBe(0);
  const rows = fs.readFileSync(join(coord, 'resource', 'pool-shadow.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  expect(rows).toEqual(outcome.run.verdict.rows);
  expect(rows).toHaveLength(3);
});

it.each([false, true])('CLI mode off never calls the sink (json=%s)', async json => {
  const log = vi.fn();
  const resolved = resolveFixture({ collect: () => report({ mode: 'off' }), log, cli: true });
  const outcome = await cliRun(resolved, json);
  expect(resolved.finish({ ...outcome, json }).code).toBe(0);
  expect(log).not.toHaveBeenCalled();
});

it.each([() => false, () => { throw Error('disk full'); }, undefined])(
  'failed or absent sink is visible and exits nonzero in text and JSON: %s', log => {
    for (const json of [false, true]) {
      const value = report(), payload = { verdict: value, stopped: 'complete' }, stderr = vi.fn();
      const lines = [JSON.stringify(payload)];
      const result = finishResourcePool({ log, stderr })({ run: { verdict: value }, code: 0, lines, json });
      expect(result.code).toBe(1);
      if (json) {
        expect(JSON.parse(result.lines.join('\n'))).toEqual(payload);
        expect(stderr).toHaveBeenCalledTimes(1);
        expect(stderr).toHaveBeenCalledWith(expect.stringContaining('UNKNOWN — shadow log sink failed'));
      } else {
        expect(result.lines.join('\n')).toContain('UNKNOWN — shadow log sink failed');
        expect(stderr).not.toHaveBeenCalled();
      }
    }
  },
);

it('an incomplete run never calls the sink and preserves the original failure', () => {
  const log = vi.fn();
  expect(finishResourcePool({ log })({ run: {}, code: 2, lines: ['refused'] }))
    .toEqual({ code: 2, lines: ['refused'] });
  expect(log).not.toHaveBeenCalled();
});

it('requires a reader and declares a readout without admission effect steps', () => {
  expect(() => resourcePoolOperation()).toThrow(/collect/);
  expect(resourcePoolOperation({ collect: vi.fn() })).toBeTruthy();
});

it('renders mode, sources, holders and digest; preserves JSON output', () => {
  const value = report({ configuredMode: 'enforce', unknown: true, digest: digestLine({ unknown: true }),
    settings: { provenance: 'fixture', unknown: true, error: 'settings\ninvalid' },
    sources: [{ source: 'fix', ok: false, error: 'bad\nfile' }],
    summary: { 'studio.units': { held: 2, classes: { 1: 0, 2: 0, 3: 2, 4: 0 } } },
    holders: [{ resource: 'studio.units', class: 3, kind: 'fix', id: 'pr-1', size: 2, source: 'fix' }] });
  const text = renderResourcePool(value);
  for (const term of ['mode shadow', 'configured enforce', 'fix: UNKNOWN', 'pr-1', value.digest, 'settings: UNKNOWN — settings invalid'])
    expect(text).toContain(term);
  expect(text).not.toContain('bad\nfile');
  expect(text).toContain('C3: 2 (observed minimum; total unknown)u');
  expect(finishResourcePool({ log: () => true })({ run: { verdict: value }, code: 0, lines: ['json'], json: true }).lines)
    .toEqual(['json']);
});

it('makes the expired red-team row count visible in the readout', () => {
  expect(renderResourcePool(report({ sources: [{ source: 'redTeam', ok: true, expiredRedTeamRows: 2 }] })))
    .toContain('2 expired red-team rows ignored (older than 24h)');
});
