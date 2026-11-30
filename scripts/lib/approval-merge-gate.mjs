/** Read-only approval classification; unknown evidence requires approval. No merge-path caller. */
import { readGh } from './proc-read.mjs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

export const REQUIRED_SELF_PATH = 'scripts/settings/pr-land-ready.json';
const unknown = reason => ({ required: true, why: `unknown: ${reason}` });
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fullSha = value => typeof value === 'string' && value.length === 40 && /^[a-f0-9]{40}$/i.test(value);
const pathsValid = paths => Array.isArray(paths) && Array.from(paths).every(path => typeof path === 'string' && path.length > 0);
const statuses = new Set(['added', 'removed', 'modified', 'renamed', 'copied', 'changed', 'unchanged']);

/** Validate the entire raw compare before collecting either current or previous names. */
export function approvalRequired({ changedFiles, guardConfigPaths } = {}) {
  if (!pathsValid(guardConfigPaths)) return unknown('invalid guardConfigPaths');
  if (!Array.isArray(changedFiles) || changedFiles.length >= 300) return unknown('file list missing or incomplete (300-file cap)');
  if (Array.from(changedFiles).some(file => !object(file) || typeof file.filename !== 'string' || file.filename.length === 0 || !statuses.has(file.status)
    || (('previous_filename' in file || file.status === 'renamed' || file.status === 'copied') && (typeof file.previous_filename !== 'string' || file.previous_filename.length === 0))))
    return unknown('invalid file row');
  const guards = new Set([REQUIRED_SELF_PATH, ...guardConfigPaths]);
  const matched = [...new Set(changedFiles.flatMap(file => [file.filename, file.previous_filename]).filter(path => guards.has(path)))].sort();
  return matched.length ? { required: true, why: `guard-config: ${matched.join(', ')}` } : { required: false, why: 'not-required' };
}

/** Resolve one immutable base snapshot; a 404 needs a complete tree proof before it means absent. */
export function classifyApprovalRequired(invocation, io = {}) {
  try {
    const { repo, base, headSha } = invocation, { gh = readGh } = io;
    if (!fullSha(headSha)) return unknown('head must be a full 40-hex sha');
    if (typeof base !== 'string' || !base.trim()) return unknown('base missing or invalid');
    if (typeof repo !== 'string' || !/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(repo) || /\s/.test(repo)) return unknown('repo missing or invalid');
    const read = endpoint => JSON.parse(gh(['api', `repos/${repo}/${endpoint}`, '--method', 'GET'],
      { timeout: 15000, maxBuffer: 4 * 1024 * 1024, throttle: { noMemo: true } }));
    let baseSha;
    try { baseSha = read(`commits/${encodeURIComponent(base)}`)?.sha; }
    catch { return unknown('base unresolved'); }
    if (!fullSha(baseSha)) return unknown('base unresolved');
    let guardConfigPaths;
    try {
      const envelope = read(`contents/${REQUIRED_SELF_PATH}?ref=${baseSha}`);
      if (envelope?.encoding !== 'base64' || typeof envelope.content !== 'string') return unknown('invalid config envelope');
      const encoded = envelope.content.replace(/\s/g, ''), bytes = Buffer.from(encoded, 'base64');
      if (!encoded || bytes.toString('base64') !== encoded) return unknown('invalid config base64');
      guardConfigPaths = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))?.prLandReady?.guardConfigPaths;
      if (!pathsValid(guardConfigPaths)) return unknown('invalid guardConfigPaths');
    } catch (error) {
      const cause = error?.cause ?? error;
      if ((error?.code !== undefined && error.code !== 'exit') || cause?.signal
        || !String(cause?.stderr ?? '').includes('HTTP 404') || JSON.parse(String(cause?.stdout))?.message !== 'Not Found')
        return unknown('config unreadable');
      const proof = read(`git/trees/${baseSha}?recursive=1`);
      if (proof?.truncated !== false || !Array.isArray(proof.tree)
        || proof.tree.some(entry => !object(entry) || typeof entry.path !== 'string' || entry.path === REQUIRED_SELF_PATH))
        return unknown('config absence unproven');
      guardConfigPaths = [];
    }
    return approvalRequired({ changedFiles: read(`compare/${baseSha}...${headSha}`)?.files, guardConfigPaths });
  } catch (error) {
    let detail = 'unreadable error';
    try { detail = String(error?.message ?? error).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').slice(0, 300); }
    catch { /* An unprintable error still requires approval. */ }
    return unknown(`gate error: ${detail}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let result;
  try {
    const { values } = parseArgs({ options: { repo: { type: 'string' }, base: { type: 'string' }, head: { type: 'string' } } });
    result = classifyApprovalRequired({ repo: values.repo, base: values.base, headSha: values.head });
  } catch { result = unknown('invalid CLI arguments'); }
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
