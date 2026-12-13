import { readFileSync } from 'node:fs';

export const readFixture = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
export const vectors = readFixture('./dmn-vectors.json');
export const fixtureFiles = Object.freeze(Object.fromEntries([
  'lease-reaper.profile.json', 'lease-reaper.flow.json', 'policy.company.json', 'policy.repo.json',
].map((name) => [`file:../fixtures/${name}`, `./dmn-fixtures/${name}`])));

// Same RFC 7386 / RFC 6901 expansion as the pinned standards validator, with a closed file table.
function mergePatch(target, patch) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return structuredClone(patch);
  const result = target && typeof target === 'object' && !Array.isArray(target) ? structuredClone(target) : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key];
    else Object.defineProperty(result, key, { value: mergePatch(result[key], value), enumerable: true, writable: true, configurable: true });
  }
  return result;
}
function setPointer(object, pointer, value) {
  const keys = pointer.split('/').slice(1).map((key) => key.replace(/~1/g, '/').replace(/~0/g, '~'));
  let current = object;
  for (const key of keys.slice(0, -1)) current = current[Array.isArray(current) ? Number(key) : key];
  const last = keys.at(-1);
  if (value === null) {
    if (Array.isArray(current)) current.splice(Number(last), 1);
    else delete current[last];
  } else if (Array.isArray(current) && last === '-') current.push(value);
  else Object.defineProperty(current, Array.isArray(current) ? Number(last) : last, { value, enumerable: true, configurable: true, writable: true });
  return object;
}
export function resolve(value) {
  if (typeof value === 'string' && value.startsWith('file:')) {
    if (!Object.hasOwn(fixtureFiles, value)) throw Error('unknown-file');
    return readFixture(fixtureFiles[value]);
  }
  if (Array.isArray(value)) return value.map(resolve);
  if (value && typeof value === 'object' && typeof value.$base === 'string') {
    if (!Object.hasOwn(vectors.bases, value.$base)) throw Error('unknown-base');
    let result = mergePatch(resolve(structuredClone(vectors.bases[value.$base])), resolve(value.patch ?? {}));
    for (const [pointer, item] of Object.entries(value.set ?? {})) result = setPointer(result, pointer, resolve(item));
    return result;
  }
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item)]));
  return value;
}
export const vector = (number) => {
  const found = vectors.vectors.find((entry) => entry.id === `FLOW-DMN-V${String(number).padStart(2, '0')}`);
  if (!found) throw Error('unknown-vector');
  return found;
};
export const R = (number) => resolve(vector(number).input);
export const bases = resolve(vectors.bases);
