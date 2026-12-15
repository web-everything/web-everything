/**
 * @file scripts/lib/repo-registry.mjs
 * @description Reader for the one repo registry, scripts/settings/repos.json (REPO-REGISTRY-HEALTH).
 *   Each repo: name, slug, aliases, ownerPath, daemons, mergePath, appInstallationId.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const REGISTRY_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'settings', 'repos.json');
const REQUIRED = ['name', 'slug', 'ownerPath', 'daemons', 'mergePath', 'appInstallationId'];

export function loadRepoRegistry(file = REGISTRY_PATH, { readFile = readFileSync } = {}) {
  const text = readFile(file, 'utf8');
  try { return JSON.parse(text); }
  catch (cause) { throw new SyntaxError(`${file}: ${cause.message}`, { cause }); }
}

export function registryNames(reg) {
  return (reg.repos ?? []).map((r) => r.name);
}

/** Find a repo by name, slug, slug tail or alias. */
export function findRepo(reg, key) {
  return (reg.repos ?? []).find((r) => [r.name, r.slug, ...(r.aliases ?? [])].includes(key)
    || r.slug?.split('/')[1] === key) ?? null;
}

const plain = value => value !== null && typeof value === 'object'
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const nonempty = value => typeof value === 'string' && value.length > 0;
const strings = value => Array.isArray(value) && Array.from(value).every(nonempty);
const keys = entry => [entry.name, entry.slug, entry.slug.split('/')[1], ...(entry.aliases ?? [])];

/** Pure schema and lookup-namespace validation; an empty problem list means valid. */
export function validateRegistry(reg) {
  if (!plain(reg)) return [`REGISTRY_SHAPE: ${reg === null ? 'null' : typeof reg}`];
  if (!('repos' in reg)) return ['REGISTRY_EMPTY: repos'];
  if (!Array.isArray(reg.repos)) return ['REGISTRY_SHAPE: repos'];
  if (!reg.repos.length) return ['REGISTRY_EMPTY: repos'];
  const problems = [], owners = new Map();
  Array.from(reg.repos).forEach((r, index) => {
    if (!plain(r)) { problems.push(`ENTRY_SHAPE: ${index}`); return; }
    const label = nonempty(r.name) ? r.name : index;
    const domains = { name: nonempty, slug: v => typeof v === 'string' && v.split('/').length === 2 && v.split('/').every(nonempty),
      ownerPath: nonempty, daemons: strings, mergePath: nonempty,
      appInstallationId: v => v === null || (Number.isInteger(v) && v > 0), aliases: strings };
    const invalid = [...REQUIRED, ...('aliases' in r ? ['aliases'] : [])].filter(f => !Object.hasOwn(r, f) || !domains[f](r[f]));
    for (const field of invalid) problems.push(`ENTRY_FIELD: ${label} ${field}`);
    if (invalid.length) return;
    for (const key of new Set(keys(r))) {
      const previous = owners.get(key) ?? [];
      for (const owner of previous) problems.push(`KEY_COLLISION: ${key} ${owner} ${label}`);
      owners.set(key, [...previous, label]);
    }
  });
  return problems;
}

/** Validate before reading the four source inventories; all IO comes from readSources. */
export function compareDrift(registry, readSources) {
  const problems = validateRegistry(registry), counts = {};
  const result = () => ({ ok: problems.length === 0, problems, counts });
  if (problems.length) return result();
  let sources;
  try { sources = readSources(); }
  catch (error) { problems.push(`SOURCES_READ: ${error?.message ?? String(error)}`); return result(); }
  if (!plain(sources)) {
    problems.push(`SOURCES_SHAPE: ${sources === null ? 'null' : typeof sources}`); return result();
  }
  for (const source of ['prototypeLoad', 'prSweep', 'uiFastLane', 'cardOnly']) {
    const names = sources[source];
    if (!Array.isArray(names)) { problems.push(`SOURCE_SHAPE: ${source}`); continue; }
    counts[source] = names.length;
    if (!names.length) problems.push(`SOURCE_EMPTY: ${source}`);
    const malformed = Array.from(names).flatMap((name, index) => nonempty(name) ? [] : [index]);
    if (malformed.length) {
      for (const index of malformed) problems.push(`SOURCE_SHAPE: ${source} ${index}`);
      continue;
    }
    for (const name of names) {
      if (registry.repos.filter(r => keys(r).includes(name)).length !== 1) problems.push(`REPO_UNRESOLVED: ${source} ${name}`);
    }
  }
  return result();
}
