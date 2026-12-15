/** DPOL-007 scopes: literals reserve subtrees; globs reserve matches, with PR ancestor holds.
 * Unsupported/legacy forms widen and report. PR paths are always literal text. No external IO.
 */
import { intersects, matchPath } from '../lib/dpol-glob.mjs';
const subtree = p => p ? [p, `${p}/**`] : ['**'];
export function toDpolGlobs(entry, { legacy = false } = {}) {
  const path = entry.replace(/\/$/, ''), parts = path.split('/');
  const literal = [];
  for (const part of parts) {
    if (!part || /[*?\[\]\\{}!]/.test(part) || part === '.' || part === '..') break;
    literal.push(part);
  }
  let root = literal.join('/'), reason;
  if (!path) reason = 'empty-path';
  else if (entry.length > 512) reason = 'too-long';
  else if (/^[\/!]|[\[\]\\{}]/.test(entry) || parts.some(p => !p || p === '.' || p === '..')) reason = 'unsupported-syntax';
  else if (legacy && /[*?]/.test(path)) reason = 'unmarked-wildcard';
  if (reason) {
    if (reason === 'empty-path' || reason === 'too-long' || entry.split(/[\/\\{},]/).some(p => p === '.' || p === '..')) root = '';
    return { globs: subtree(root), root, reason };
  }
  const glob = parts.map(p => p === '**' ? p : p.replace(/\*+/g, '*')).join('/');
  return { globs: /[*?]/.test(path) && !entry.endsWith('/') ? [glob] : subtree(glob), root, reason: undefined };
}
export function convertScope(file, legacy = false) {
  const colon = file.indexOf(':');
  return { repo: file.slice(0, colon), ...toDpolGlobs(file.slice(colon + 1), { legacy }) };
}
export function scopesOverlap(query, held, file, isPr) {
  const colon = file.indexOf(':'), repo = file.slice(0, colon), path = file.slice(colon + 1);
  const ancestor = path.replace(/\/$/, '');
  if (query.repo !== repo) return false;
  return isPr ? query.globs.some(g => matchPath(g, path)) || Boolean(query.root && (ancestor === query.root || query.root.startsWith(`${ancestor}/`)))
    : query.globs.some(a => held.globs.some(b => intersects(a, b)));
}
