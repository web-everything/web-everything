/** Shared waiver reads without the prototype loader's adoption and smoke capabilities. */
import { readStore, storePath, withdrawnRevocations } from './ruled-weakened-store.mjs';
import { mergeRuledWeakened } from './prototype-load.mjs';

/** Preserve tool/platform precedence and matching; ops contributes only validated entries. */
export function loadRuledWeakened({ platform, tool, fs, env, warn = console.warn, scopeRef, warnOther }) {
  const isRevoked = withdrawnRevocations({ fs, env, warn, scopeRef, ...(warnOther ? { warnOther } : {}) });
  const merged = mergeRuledWeakened(platform, tool, warn).filter(e => !isRevoked(e));
  const store = readStore({ path: storePath(env), fs, warn });
  if (store.error) warn(`WARNING: ruled-weakened store unreadable: ${store.error}; no ops waivers loaded. Restore store readability and retry.`);
  const key = e => JSON.stringify([e.ref, e.sha.toLowerCase(), e.ruling]);
  const seen = new Set(merged.map(key));
  for (const entry of store.entries) {
    if (isRevoked(entry)) continue;
    if (!seen.has(key(entry))) { seen.add(key(entry)); merged.push({ ...entry, layer: 'ops' }); }
  }
  return merged;
}
