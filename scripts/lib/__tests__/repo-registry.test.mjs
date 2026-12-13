/**
 * @file scripts/lib/__tests__/repo-registry.test.mjs
 * @description Pins the one repo registry (scripts/settings/repos.json) and its drift guard against the
 *   repo lists other settings files keep (REPO-REGISTRY-HEALTH).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadRepoRegistry, registryNames, validateRegistry, findRepo } from '../repo-registry.mjs';
import * as registry from '../repo-registry.mjs';
import { tmpdir } from 'node:os';
import { CONSTELLATION_REPOS } from '../constellation-repos.mjs';

const settings = (name) => JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'settings', name), 'utf8'));

const repoSources = ({ prototypeLoad, prSweep, review }) => ({
  prototypeLoad: Object.values(prototypeLoad.daemons).map((d) => d.repo).filter(Boolean),
  prSweep: prSweep.prSweep.repos,
  uiFastLane: Object.keys(review.uiFastLane.paths),
  cardOnly: review.autoRoundGrant.cardOnly.repos,
});
const assertRegistered = (reg, sources) => {
  for (const [source, names] of Object.entries(sources)) {
    expect(names.length, `${source} must contribute repos`).toBeGreaterThan(0);
    for (const n of names) expect(findRepo(reg, n), `${source}: ${n} missing from scripts/settings/repos.json`).toBeTruthy();
  }
};

describe('repo registry', () => {
  it('every repo in prototype-load, pr-sweep and review settings is in the registry', () => {
    const reg = loadRepoRegistry();
    assertRegistered(reg, repoSources({
      prototypeLoad: settings('prototype-load.json'), prSweep: settings('pr-sweep.json'), review: settings('review.json'),
    }));
  });

  it.each(['uiFastLane', 'cardOnly'])('rejects unregistered repos in review %s', (source) => {
    const review = settings('review.json');
    if (source === 'uiFastLane') review.uiFastLane.paths = { 'bogus/unregistered': [] };
    else review.autoRoundGrant.cardOnly.repos = ['bogus/unregistered'];
    const sources = repoSources({ prototypeLoad: settings('prototype-load.json'), prSweep: settings('pr-sweep.json'), review });
    expect(() => assertRegistered(loadRepoRegistry(), sources)).toThrow(/bogus\/unregistered missing/);
  });

  it.each(['prototypeLoad', 'prSweep', 'uiFastLane', 'cardOnly'])('refuses an empty %s extraction', (source) => {
    expect(() => assertRegistered(loadRepoRegistry(), { [source]: [] })).toThrow(/must contribute repos/);
  });

  it('uses every constellation repo slug as a canonical registry slug', () => {
    const reg = loadRepoRegistry();
    for (const { slug } of Object.values(CONSTELLATION_REPOS)) expect(reg.repos.some((r) => r.slug === slug), slug).toBe(true);
  });

  it('finds a repo by name, slug, slug tail and alias', () => {
    const entry = { name: 'display-name', slug: 'owner/slug-tail', aliases: ['legacy/name'] };
    for (const key of ['display-name', 'owner/slug-tail', 'slug-tail', 'legacy/name']) {
      expect(findRepo({ repos: [entry] }, key)).toBe(entry);
    }
    expect(findRepo({ repos: [entry] }, 'unregistered/repo')).toBeNull();
  });

  it('retains lookup aliases for the pre-transfer slugs', () => {
    const reg = loadRepoRegistry();
    expect(findRepo(reg, 'chalbert/web-everything')?.slug).toBe('web-everything/web-everything');
    expect(findRepo(reg, 'chalbert/frontierui')?.slug).toBe('frontier-ui/frontierui');
  });

  it('every entry carries the full schema', () => {
    const reg = loadRepoRegistry();
    expect(validateRegistry(reg)).toEqual([]);
    expect(registryNames(reg)).toEqual(expect.arrayContaining(['web-everything', 'plateau-app', 'frontierui']));
  });

  it('validateRegistry flags a missing field', () => {
    expect(validateRegistry({ repos: [{ name: 'x' }] }).length).toBeGreaterThan(0);
  });
});


describe('rejects an absent or empty registry before drift comparison', () => {
  const entry = (overrides = {}) => ({ name: 'display', slug: 'owner/tail', ownerPath: 'fixture',
    daemons: [], mergePath: 'normal PR', appInstallationId: null, ...overrides });
  const valid = () => ({ repos: [entry()] });
  const sources = () => Object.fromEntries(['prototypeLoad', 'prSweep', 'uiFastLane', 'cardOnly'].map(k => [k, ['display']]));
  const compare = (...args) => registry.compareDrift(...args);

  it.each([{}, { repos: [] }])('T1-validator rejects empty registry %j', reg => {
    expect(validateRegistry(reg)).toEqual(expect.arrayContaining([expect.stringMatching(/^REGISTRY_EMPTY: /)]));
  });
  it.each([null, 42, 'x', [], { repos: {} }, { repos: 'x' }, { repos: null }].map(value => [value]))('T2 rejects root/repos shape %j', reg => {
    expect(validateRegistry(reg)).toEqual(expect.arrayContaining([expect.stringMatching(/^REGISTRY_SHAPE: /)]));
  });
  it.each([null, 7, []].map(value => [value]))('T2 rejects entry shape %j', value => {
    expect(validateRegistry({ repos: [value] })).toContain('ENTRY_SHAPE: 0');
  });
  it.each(['name', 'slug', 'ownerPath', 'daemons', 'mergePath', 'appInstallationId'])('T2 rejects missing %s', field => {
    const value = entry(); delete value[field];
    expect(validateRegistry({ repos: [value] })).toContain(`ENTRY_FIELD: ${field === 'name' ? 0 : 'display'} ${field}`);
  });
  it.each(Object.entries({ name: ['', 5], slug: ['noslash', 'a/b/c', '/x', 'x/'], ownerPath: ['', 5],
    daemons: ['x', [1], ['']], mergePath: ['', 5], appInstallationId: ['12', 0, -1, 1.5], aliases: ['x', ['']] })
    .flatMap(([field, values]) => values.map(value => [field, value])))('T2 rejects %s=%j', (field, value) => {
    expect(validateRegistry({ repos: [entry({ [field]: value })] })).toContain(`ENTRY_FIELD: ${field === 'name' ? 0 : 'display'} ${field}`);
  });
  it.each([
    ['name/name', { name: 'display' }, 'display'], ['slug/slug', { slug: 'owner/tail' }, 'owner/tail'],
    ['tail/tail', { slug: 'other/tail' }, 'tail'], ['alias/alias', { aliases: ['legacy'] }, 'legacy'],
    ['alias/name', { name: 'legacy' }, 'legacy'], ['alias/tail', { slug: 'other/legacy' }, 'legacy'],
    ['name/tail', { slug: 'other/display' }, 'display'],
  ])('T3 rejects %s collision', (_label, overrides, key) => {
    const second = entry({ name: 'second', slug: 'other/second', ...overrides });
    expect(validateRegistry({ repos: [entry({ aliases: ['legacy'] }), second] }))
      .toContain(`KEY_COLLISION: ${key} display ${second.name}`);
  });
  it('T3 permits repeated keys within one entry', () => {
    expect(validateRegistry({ repos: [entry({ name: 'tail', aliases: ['tail', 'owner/tail'] })] })).toEqual([]);
  });
  it('T7-validator accepts null installation, empty daemons and omitted aliases', () => {
    expect(validateRegistry(valid())).toEqual([]);
  });
  it.each([{}, { repos: [] }, { repos: [entry(), entry({ name: 'second', slug: 'other/tail' })] }])('T1-spy/T9 validates before reading %j', reg => {
    const read = vi.fn(sources);
    const result = compare(reg, read);
    expect(result.ok).toBe(false); expect(result.counts).toEqual({});
    expect(result.problems[0]).toMatch(/^(REGISTRY_EMPTY|KEY_COLLISION): /);
    expect(read).not.toHaveBeenCalled();
  });
  it.each(['ENOENT', 'EACCES'])('T1b-inject preserves %s', code => {
    const path = join('fixture', 'missing.json'); const error = Object.assign(new Error(code), { code, path });
    const readFile = vi.fn(() => { throw error; });
    try { loadRepoRegistry(path, { readFile }); expect.fail('expected read failure'); }
    catch (caught) { expect(caught).toBe(error); }
    expect(readFile).toHaveBeenCalledWith(path, 'utf8');
  });
  it('T1b-parse-path names the file and retains the cause', () => {
    const path = join('fixture', 'invalid.json');
    try { loadRepoRegistry(path, { readFile: () => '{' }); expect.fail('expected parse failure'); }
    catch (error) { expect(error).toBeInstanceOf(SyntaxError); expect(error.message).toContain(path); expect(error.cause).toBeInstanceOf(SyntaxError); }
  });
  it('T1b-fs preserves missing-path errors', () => {
    const dir = mkdtempSync(join(tmpdir(), 'registry-'));
    try { const path = join(dir, 'missing.json'); expect(() => loadRepoRegistry(path)).toThrow(expect.objectContaining({ code: 'ENOENT', path })); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.skipIf(!process.getuid || process.getuid() === 0)('T1b-fs preserves EACCES (requires non-root POSIX uid)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'registry-')); const path = join(dir, 'denied.json');
    try { writeFileSync(path, '{}'); chmodSync(path, 0o000); expect(() => loadRepoRegistry(path)).toThrow(expect.objectContaining({ code: 'EACCES', path })); }
    finally { chmodSync(path, 0o600); rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(['prototypeLoad', 'prSweep', 'uiFastLane', 'cardOnly'])('T4 refuses empty %s', source => {
    const input = sources(); input[source] = [];
    expect(compare(valid(), () => input)).toEqual({ ok: false, problems: [`SOURCE_EMPTY: ${source}`], counts: Object.fromEntries(Object.keys(input).map(k => [k, input[k].length])) });
  });
  it.each(['prototypeLoad', 'prSweep', 'uiFastLane', 'cardOnly'])('T5 refuses unresolved %s', source => {
    const input = sources(); input[source] = ['unknown'];
    expect(compare(valid(), () => input).problems).toEqual([`REPO_UNRESOLVED: ${source} unknown`]);
  });
  it('T7-drift resolves names, slugs, tails and aliases with exactly one source read', () => {
    const read = vi.fn(() => ({ prototypeLoad: ['display'], prSweep: ['owner/tail'], uiFastLane: ['tail'], cardOnly: ['legacy'] }));
    expect(compare({ repos: [entry({ aliases: ['legacy'] })] }, read)).toEqual({ ok: true, problems: [], counts: { prototypeLoad: 1, prSweep: 1, uiFastLane: 1, cardOnly: 1 } });
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('T8 contains source read failures', () => {
    expect(compare(valid(), () => { throw new Error('unreadable'); })).toEqual({ ok: false, problems: ['SOURCES_READ: unreadable'], counts: {} });
  });
  it.each([null, 42, []].map(value => [value]))('T8 refuses source set %j', value => {
    expect(compare(valid(), () => value)).toEqual({ ok: false, problems: [expect.stringMatching(/^SOURCES_SHAPE: /)], counts: {} });
  });
  it.each([['cardOnly', undefined, 'cardOnly'], ['prSweep', 'x', 'prSweep'], ['uiFastLane', ['display', 5], 'uiFastLane 1'], ['prototypeLoad', [''], 'prototypeLoad 0']])('T8 refuses malformed %s', (source, value, named) => {
    const input = sources(); if (value === undefined) delete input[source]; else input[source] = value;
    const result = compare(valid(), () => input);
    expect(result.ok).toBe(false); expect(result.problems).toEqual([`SOURCE_SHAPE: ${named}`]);
    expect(result.counts).toEqual(Object.fromEntries(Object.entries(input).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length])));
  });
});
