/** Read-only report of commit author, committer and Co-authored-by identities only.
 * A complete report grants no publication authority; tagger, mergetag and other trailers are outside scope. */
import { spawnSync as nativeSpawnSync } from 'node:child_process';
import { constants, openSync, fstatSync, readSync, closeSync, lstatSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { devNull } from 'node:os';
import { isDirectEntry } from './lib/direct-entry-guard.mjs';
import { performance } from 'node:perf_hooks';

// Oversized evidence refuses the entire scan. Operators must select smaller explicit ref graphs
// or arrange a separately reviewed offline scan; an incomplete report is never clearance.
export const MAX_CAPTURE_BYTES = 1024 * 1024;
export const MAX_COMMITS = 100_000;
const MAX_REFS = 1024, MAX_POLICY_BYTES = 64 * 1024;
const SCAN_MS = 60_000, CALL_MS = 5000;
const MAX_GRAPH_BYTES = (MAX_COMMITS + 1) * 65, SIZE_BATCH = 1024;
const end = '(?![\\s\\S])';
const oidPattern = new RegExp(`^(?:[a-f0-9]{40}|[a-f0-9]{64})${end}`);
class Refusal extends Error {
  constructor(category, status = 3) { super(category); this.category = category; this.status = status; }
}
const refuse = (category, status) => { throw new Refusal(category, status); };
const normalizeEmail = value => value.trim().toLowerCase();
function boundedFile(path, limit, category) {
  let fd;
  try {
    // Nonblocking open also refuses FIFOs/devices without waiting on private input.
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > limit) refuse(category, 2);
    const buffer = Buffer.alloc(limit + 1);
    let size = 0, n;
    while (size <= limit && (n = readSync(fd, buffer, size, buffer.length - size, null)) > 0) size += n;
    if (size > limit) refuse(category, 2);
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size));
  } catch { refuse(category, 2); }
  finally { if (fd !== undefined) closeSync(fd); }
}
function validEmail(value) {
  const at = value.indexOf('@');
  if (at <= 0 || at === value.length - 1 || value.indexOf('@', at + 1) !== -1) return false;
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (char === '<' || char === '>' || !char.trim() || code < 32 || code === 127) return false;
  }
  return true;
}
function parseIdentity(value) {
  const open = value.indexOf('<'), close = value.indexOf('>');
  if (open <= 0 || close !== value.length - 1 || value.indexOf('<', open + 1) !== -1
    || value[open - 1].trim() !== '') refuse('invalid-commit');
  const name = value.slice(0, open), email = value.slice(open + 1, close);
  if (!name.trim() || name.includes('\r') || name.includes('\n') || name.includes('\0')
    || !validEmail(email)) refuse('invalid-commit');
  return normalizeEmail(email);
}
function parseHeader(value) {
  const zoneStart = value.lastIndexOf(' '), stampStart = value.lastIndexOf(' ', zoneStart - 1);
  if (stampStart < 0 || zoneStart <= stampStart) refuse('invalid-commit');
  const stamp = value.slice(stampStart + 1, zoneStart), zone = value.slice(zoneStart + 1);
  const digits = text => text.length > 0 && [...text].every(char => char >= '0' && char <= '9');
  if (stamp.length > 20 || !digits(stamp.startsWith('-') ? stamp.slice(1) : stamp)
    || zone.length !== 5 || !['+', '-'].includes(zone[0]) || !digits(zone.slice(1))
    || Number(zone.slice(1, 3)) > 23 || Number(zone.slice(3)) > 59) refuse('invalid-commit');
  const seconds = BigInt(stamp);
  if (seconds < -(2n ** 63n) || seconds > 2n ** 63n - 1n) refuse('invalid-commit');
  return parseIdentity(value.slice(0, stampStart));
}
function trimHorizontal(value) {
  let start = 0, end = value.length;
  while (start < end && (value[start] === ' ' || value[start] === '\t')) start++;
  while (end > start && (value[end - 1] === ' ' || value[end - 1] === '\t')) end--;
  return value.slice(start, end);
}
function parseCommit(buffer, oidLength) {
  // Bound all header/message work before decoding, splitting or matching any pattern.
  // Oversize evidence needs a separately reviewed offline scan (see the capture bound).
  if (buffer.length > MAX_CAPTURE_BYTES) refuse('operational-error');
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch { refuse('invalid-commit'); }
  const separator = text.indexOf('\n\n');
  if (separator < 0 || text.includes('\0')) refuse('invalid-commit');
  const values = {}, parents = [];
  let trees = 0, previous;
  for (const line of text.slice(0, separator).split('\n')) {
    if (line.startsWith(' ')) {
      if (!previous || ['author', 'committer', 'tree', 'parent'].includes(previous)) refuse('invalid-commit');
      continue;
    }
    const header = /^([a-zA-Z0-9-]+) (.+)$/.exec(line);
    if (!header) refuse('invalid-commit');
    const [, key, value] = header;
    previous = key;
    if (key === 'tree' || key === 'parent') {
      if (!oidPattern.test(value) || value.length !== oidLength) refuse('invalid-commit');
      if (key === 'tree') trees++; else parents.push(value);
    }
    if (key === 'author' || key === 'committer') {
      if (Object.hasOwn(values, key)) refuse('invalid-commit');
      values[key] = [parseHeader(value)];
    }
  }
  if (trees !== 1 || !values.author || !values.committer) refuse('invalid-commit');
  values.coauthor = [];
  const lines = text.slice(separator + 2).replaceAll('\r\n', '\n').split('\n').slice(1);
  // The subject is prose, not a coauthor declaration. Inspect every subsequent
  // raw-message line, including comments and scissors/patch sections.
  // Recognize indented keys before continuations so layout cannot hide an identity.
  let coauthor = false;
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon !== -1 && trimHorizontal(line.slice(0, colon)).toLowerCase() === 'co-authored-by') {
      coauthor = true;
      let start = colon + 1;
      while (line[start] === ' ' || line[start] === '\t') start++;
      values.coauthor.push(parseIdentity(line.slice(start)));
    } else if (trimHorizontal(line) === '') {
      coauthor = false;
    } else if (line[0] === ' ' || line[0] === '\t') {
      if (coauthor) refuse('invalid-commit');
    } else {
      coauthor = false;
    }
  }
  return { values, parents };
}

/** All subprocess sites stay literal and visible to push-gate-lint; IO/clock ports allow hermetic probes. */
export function scanPublicGitIdentities(argv, { spawnSync = nativeSpawnSync, now = () => performance.now(), env = process.env } = {}) {
  try {
    let repo, policyFile;
    const refs = [];
    if (!Array.isArray(argv) || argv.length > 2 * MAX_REFS + 4) refuse('invalid-arguments', 2);
    for (let i = 0; i < argv.length; i += 2) {
      const flag = argv[i], value = argv[i + 1];
      if (typeof value !== 'string' || !value || value.includes('\0')) refuse('invalid-arguments', 2);
      if (flag === '--repo' && repo === undefined) repo = value;
      else if (flag === '--policy-file' && policyFile === undefined) policyFile = value;
      else if (flag === '--ref') refs.push(value);
      else refuse('invalid-arguments', 2);
    }
    if (!repo || !isAbsolute(repo) || !policyFile || !isAbsolute(policyFile) || !refs.length
      || refs.some(ref => !ref.startsWith('refs/') || /[\s\x00-\x1f\x7f^~:?*\[\\]/u.test(ref) || ref.includes('@{')
        || ref.includes('..') || ref.includes('//') || ref.endsWith('/') || ref.endsWith('.')
        || ref.split('/').some(part => part.startsWith('.') || part.endsWith('.lock')))) refuse('invalid-arguments', 2);
    let policy;
    try { policy = JSON.parse(boundedFile(policyFile, MAX_POLICY_BYTES, 'invalid-policy')); }
    catch { refuse('invalid-policy', 2); }
    if (!Array.isArray(policy) || !policy.length || policy.some(value => typeof value !== 'string'
      || !validEmail(value.trim()))) refuse('invalid-policy', 2);
    const forbidden = new Set(policy.map(normalizeEmail));
    // No ambient Git selectors/configuration, replacements, prompts, hooks or transports.
    const gitEnv = { PATH: env.PATH, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_SYSTEM: devNull, GIT_NO_REPLACE_OBJECTS: '1',
      GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0',
      GIT_CONFIG_COUNT: '3', GIT_CONFIG_KEY_0: 'protocol.allow', GIT_CONFIG_VALUE_0: 'never',
      GIT_CONFIG_KEY_1: 'core.commitGraph', GIT_CONFIG_VALUE_1: 'false',
      GIT_CONFIG_KEY_2: 'gc.auto', GIT_CONFIG_VALUE_2: '0' };
    const started = now();
    const timeout = () => {
      const remaining = SCAN_MS - (now() - started);
      if (!Number.isFinite(remaining) || remaining <= 0 || remaining > SCAN_MS) refuse('operational-error');
      return Math.min(CALL_MS, Math.ceil(remaining));
    };
    const checked = (result, category = 'operational-error', allowed = [0], limit = MAX_CAPTURE_BYTES) => {
      if (!result || result.error || result.signal || !Number.isInteger(result.status)) refuse('operational-error');
      if (!allowed.includes(result.status)) refuse(category);
      if (!Buffer.isBuffer(result.stdout) || result.stdout.length > limit) refuse('operational-error');
      return result.stdout;
    };
    const shallow = checked(spawnSync('git', ['-C', repo, 'rev-parse', '--is-shallow-repository'],
      { env: gitEnv, timeout: timeout(), maxBuffer: MAX_CAPTURE_BYTES })).toString();
    if (shallow === 'true\n') refuse('incomplete-graph');
    if (shallow !== 'false\n') refuse('operational-error');
    const graftPath = checked(spawnSync('git', ['-C', repo, 'rev-parse', '--path-format=absolute', '--git-path', 'info/grafts'],
      { env: gitEnv, timeout: timeout(), maxBuffer: MAX_CAPTURE_BYTES })).toString();
    if (!graftPath.endsWith('\n') || !isAbsolute(graftPath.slice(0, -1))) refuse('operational-error');
    try { lstatSync(graftPath.slice(0, -1)); refuse('grafts-present'); }
    catch (error) { if (error instanceof Refusal) throw error; if (error.code !== 'ENOENT') refuse('operational-error'); }
    const resolved = [];
    for (const ref of refs) {
      const format = spawnSync('git', ['-C', repo, 'check-ref-format', ref],
        { env: gitEnv, timeout: timeout(), maxBuffer: MAX_CAPTURE_BYTES });
      checked(format, 'operational-error', [0, 1]);
      if (format.status === 1) refuse('invalid-arguments', 2);
      // --verify requires this exact full ref: no DWIM expansion into a shadow namespace.
      const resolution = spawnSync('git', ['-C', repo, 'show-ref', '--verify', '--hash', '--', ref],
        { env: gitEnv, timeout: timeout(), maxBuffer: MAX_CAPTURE_BYTES });
      const resolvedBytes = checked(resolution, 'operational-error', [0, 1, 128]);
      if (resolution.status !== 0) {
        // Git distinguishes a dangling exact ref from a missing name in its C-locale
        // diagnostic. It is inspected only for classification and never emitted.
        if (Buffer.isBuffer(resolution.stderr) && resolution.stderr.length <= MAX_CAPTURE_BYTES
          && resolution.stderr.includes(Buffer.from('fatal: git show-ref: bad ref '))) refuse('incomplete-graph');
        refuse('missing-ref');
      }
      const oid = resolvedBytes.toString().replace(/\n$/, '');
      if (!oidPattern.test(oid)) refuse('operational-error');
      const peeled = checked(spawnSync('git', ['-C', repo, 'rev-parse', '--verify', '--end-of-options', `${oid}^{}`],
        { env: gitEnv, timeout: timeout(), maxBuffer: MAX_CAPTURE_BYTES }), 'incomplete-graph').toString().replace(/\n$/, '');
      if (!oidPattern.test(peeled) || peeled.length !== oid.length) refuse('operational-error');
      resolved.push({ ref: '[redacted]', oid: peeled });
    }
    // Enumerate once, then pack byte-bounded object reads. Walking raw parents with
    // one subprocess per commit cannot finish a long linear history within SCAN_MS.
    const graphOutput = checked(spawnSync('git', ['-C', repo, 'rev-list', `--max-count=${MAX_COMMITS + 1}`, '--stdin'],
      { env: gitEnv, timeout: timeout(), maxBuffer: MAX_GRAPH_BYTES,
        input: resolved.map(ref => `${ref.oid}\n`).join('') }), 'incomplete-graph', [0], MAX_GRAPH_BYTES).toString();
    if (graphOutput && !graphOutput.endsWith('\n')) refuse('incomplete-graph');
    const graph = graphOutput ? graphOutput.slice(0, -1).split('\n') : [];
    if (graph.length > MAX_COMMITS) refuse('operational-error');
    const oidLength = resolved[0].oid.length, reachable = new Set(graph), selected = new Set(resolved.map(ref => ref.oid));
    if (graph.some(oid => !oidPattern.test(oid) || oid.length !== oidLength) || reachable.size !== graph.length) refuse('incomplete-graph');
    if ([...selected].some(oid => !reachable.has(oid))) refuse('non-commit-ref');
    const fieldsCovered = ['author', 'committer', 'coauthor'];
    const matches = [], counts = { commits: 0, matchingCommits: 0, author: 0, committer: 0, coauthor: 0 };
    for (let start = 0; start < graph.length; start += SIZE_BATCH) {
      const oids = graph.slice(start, start + SIZE_BATCH);
      const sizes = checked(spawnSync('git', ['-C', repo, 'cat-file', '--batch-check'],
        { env: gitEnv, timeout: timeout(), maxBuffer: MAX_CAPTURE_BYTES, input: `${oids.join('\n')}\n` }), 'incomplete-graph').toString().split('\n');
      if (sizes.pop() !== '' || sizes.length !== oids.length) refuse('incomplete-graph');
      const objects = sizes.map((line, index) => {
        const header = /^([a-f0-9]+) (commit|tag|tree|blob) ([0-9]+)$/.exec(line);
        if (!header || header[1] !== oids[index]) refuse('incomplete-graph');
        if (header[2] !== 'commit') refuse(selected.has(header[1]) ? 'non-commit-ref' : 'invalid-commit');
        const size = Number(header[3]), bytes = Buffer.byteLength(line) + size + 2;
        if (!Number.isSafeInteger(size) || bytes > MAX_CAPTURE_BYTES) refuse('operational-error');
        return { oid: header[1], line, size, bytes };
      });
      let next = 0;
      while (next < objects.length) {
        const batch = []; let bytes = 0;
        while (next < objects.length && bytes + objects[next].bytes <= MAX_CAPTURE_BYTES) {
          bytes += objects[next].bytes; batch.push(objects[next++]);
        }
        const output = checked(spawnSync('git', ['-C', repo, 'cat-file', '--batch'],
          { env: gitEnv, timeout: timeout(), maxBuffer: MAX_CAPTURE_BYTES,
            input: batch.map(object => `${object.oid}\n`).join('') }), 'incomplete-graph');
        let offset = 0;
        for (const object of batch) {
          const lineEnd = output.indexOf(10, offset), dataStart = lineEnd + 1, dataEnd = dataStart + object.size;
          if (lineEnd < offset || output.subarray(offset, lineEnd).toString() !== object.line
            || output[dataEnd] !== 10) refuse('incomplete-graph');
          const { values, parents } = parseCommit(output.subarray(dataStart, dataEnd), oidLength);
          // Cross-check the raw graph: traversal truncation cannot silently omit a parent.
          if (parents.some(parent => !reachable.has(parent))) refuse('incomplete-graph');
          counts.commits++;
          const fields = fieldsCovered.filter(field => values[field].some(email => forbidden.has(email)));
          if (fields.length) {
            matches.push({ oid: object.oid, fields }); counts.matchingCommits++;
            for (const field of fields) counts[field]++;
          }
          offset = dataEnd + 1;
        }
        if (offset !== output.length) refuse('incomplete-graph');
      }
    }
    timeout();
    return { status: 0, output: { version: 1, complete: true, fieldsCovered,
      refs: resolved.sort((a, b) => a.oid.localeCompare(b.oid)),
      matches: matches.sort((a, b) => a.oid.localeCompare(b.oid)), counts } };
  } catch (error) {
    return { status: error instanceof Refusal ? error.status : 3,
      output: { version: 1, complete: false, error: error instanceof Refusal ? error.category : 'operational-error' } };
  }
}

if (isDirectEntry(import.meta.url)) {
  const { status, output } = scanPublicGitIdentities(process.argv.slice(2));
  process.stdout.write(`${JSON.stringify(output)}\n`);
  process.exitCode = status;
}
