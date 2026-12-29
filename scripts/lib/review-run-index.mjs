/** Bounded discovery hint, never review evidence. Lives beside the shared runs folder.
 * Overflow/corruption/missing records fall back to the ordinary scan and its HOLD.
 * Backfill stages a complete pass over review ids, at most 50 payloads per drain tick.
 * Per-record lists longer than INLINE_ROWS live in digest-checked side files, so the index
 * that every record write rewrites stays small.
 */
import { closeSync, constants, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { isValidRunId, parseRunRecord } from '../operations/run-record.mjs';
import { NAME_RE, listRunIds } from '../operations/run-store.mjs';
import { withFileLock, writeJsonAtomic } from './atomic-json-file.mjs';

/** Shared scan/backfill guard: even unrelated malformed evidence prevents a negative proof. */
export function assertReviewRunEvidence(run) {
  const object = value => value != null && typeof value === 'object' && !Array.isArray(value);
  if (!object(run) || typeof run.op !== 'string' || !run.op.trim()) throw Error('run identity unreadable');
  // The filename is only a candidate selector. Missing identity must not classify
  // a corrupt review as unrelated and turn an incomplete scan into a proof.
  if (run.op === 'review-pr' && (!object(run.input)
    || typeof run.input.repo !== 'string' || !run.input.repo.trim()
    || !['string', 'number'].includes(typeof run.input.pr)
    || !Number.isSafeInteger(Number(run.input.pr)) || Number(run.input.pr) <= 0
    || !Array.isArray(run.effects)
    || !(run.pending == null || object(run.pending))
    || !(run.verdict === null || (object(run.verdict)
      && typeof run.verdict.verdict === 'string' && run.verdict.verdict.trim())))) {
    throw Error('review run identity or evidence unreadable');
  }
}

const FULL_VALIDATION_VERSION = 1; // Older full snapshots did not validate verdict evidence.
const MAX_KEYS = 512, MAX_IDS = 32, MAX_BYTES = 1024 * 1024;
const FULL_MAX_BYTES = 4 * MAX_BYTES; // open/full snapshots plus a bounded staged pass
// Per-record files (pass progress, long snapshots): about 200 bytes a record.
const STATE_MAX_BYTES = 8 * MAX_BYTES, MAX_RECORDS = 24_000, INLINE_ROWS = 1000;
const sha256 = text => createHash('sha256').update(text).digest('hex');
const reviewId = id => isValidRunId(id) && id.startsWith('review-pr-');
const keyOf = (repo, pr) => typeof repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(repo)
  && Number.isSafeInteger(Number(pr)) && Number(pr) > 0 ? `${repo}#${Number(pr)}` : null;
export const reviewRunIndexPath = runsDir => join(dirname(runsDir), `${basename(runsDir)}-review-index.json`);
/** Filename discovery is a complete candidate set only while the names stay stable.
 * One top-level readdir, no name or metadata exclusion. All review ids require parsing.
 * Claims and archived evidence require operator restoration before proving absence. */
export function readNamedCandidates(runsDir, repo, pr, { list = listRunIds, readdir = readdirSync } = {}) {
  try {
    if (!keyOf(repo, pr)) return null;
    const names = readdir(runsDir).sort();
    if (names.some(name => /^\.review-pr-.*\.archiving-/.test(name))) return null;
    if (names.includes('archive')) {
      const archiveDir = join(runsDir, 'archive', 'review-pr');
      try {
        // Flat archives have no verified repo/PR key. Any review filename may
        // hide this PR's evidence; restore it before proving absence.
        if (readdir(archiveDir).some(name => name.startsWith('review-pr-') && name.endsWith('.json'))) return null;
      } catch (error) { if (error.code !== 'ENOENT') return null; }
      try {
        if (readdir(join(archiveDir, ...repo.split('/'), String(Number(pr)))).length) return null;
      } catch (error) { if (error.code !== 'ENOENT') return null; }
    }
    const all = list === listRunIds
      ? names.filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)).filter(reviewId)
      : list(runsDir).filter(reviewId).sort();
    const legacy = all.filter(id => !NAME_RE.test(id)).length;
    return Object.defineProperty({ ids: all, source: 'names', legacy, mismatch: 0 }, 'snapshot', { value: JSON.stringify([names, all]) });
  } catch { return null; }
}

/** One open, so the file checked is the file read. Only a regular file, never a wait on a pipe, and the
 * limit holds while reading. */
function readText(path, maxBytes) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    if (!fstatSync(fd).isFile()) throw Error('review index is not a regular file');
    const chunks = [];
    for (let total = 0, read = -1; read !== 0; total += read) {
      const chunk = Buffer.allocUnsafe(64 * 1024);
      read = readSync(fd, chunk, 0, chunk.length, null);
      if (total + read > maxBytes) throw Error('review index oversized');
      chunks.push(chunk.subarray(0, read));
    }
    return Buffer.concat(chunks).toString('utf8');
  } finally { closeSync(fd); }
}
function readJson(path, maxBytes = MAX_BYTES) {
  return JSON.parse(readText(path, maxBytes));
}
function validEntries(index) {
  return index && typeof index === 'object' && !Array.isArray(index) && Object.keys(index).length <= MAX_KEYS
    && Object.entries(index).every(([key, entries]) => key.length <= 256 && Array.isArray(entries) && entries.length <= MAX_IDS
      && entries.every(row => reviewId(row?.id) && Number.isFinite(row.mtimeMs)));
}
// Bind completeness to the exact rebuilt entries and loss markers. Stat-only
// file coverage cannot detect deleted keys/rows in an otherwise intact sidecar.
// This is a consistency check, not authentication against a writer forging both.
function fullEntriesDigest(full) {
  return createHash('sha256').update(JSON.stringify([full.entries, full.evicted])).digest('hex');
}
function hasFullEntriesProof(full) {
  return typeof full?.completeness?.entriesDigest === 'string'
    && full.completeness.entriesDigest === fullEntriesDigest(full);
}
function load(path) {
  const index = readJson(path, FULL_MAX_BYTES);
  if (index?.version === 2 && validEntries(index.entries)) return index;
  if (validEntries(index)) return { version: 2, entries: index }; // legacy hints have no completeness proof
  throw Error('invalid review index');
}
function writeBounded(path, value, maxBytes = FULL_MAX_BYTES) {
  const text = `${JSON.stringify(value)}\n`;
  if (Buffer.byteLength(text) > maxBytes) throw Error('review index oversized; inspect omitted runs manually');
  // Same atomic temp-and-rename, without indentation.
  writeJsonAtomic(path, value, { writeFileSyncFn: (tmp, _indented, options) => writeFileSync(tmp, text, options) });
}
/** A long list is stored once in `<index>.<name>`; the index keeps only its digest. */
function packRows(path, name, rows) {
  if (rows.length <= INLINE_ROWS) return rows;
  writeBounded(`${path}.${name}`, rows, STATE_MAX_BYTES);
  return { digest: sha256(`${JSON.stringify(rows)}\n`) };
}
function unpackRows(path, name, value) {
  if (typeof value?.digest !== 'string') return value;
  const text = readText(`${path}.${name}`, STATE_MAX_BYTES);
  if (sha256(text) !== value.digest) throw Error('review index side file does not match');
  return JSON.parse(text);
}
/** Poison markers are never removed, so a long list is kept as its digest only. */
const packPoisons = names => names.length <= INLINE_ROWS ? names : { digest: sha256(JSON.stringify(names)) };
// An older index lists every name; that still answers when the lists are equal.
const samePoisons = (stored, names) => JSON.stringify(stored) === JSON.stringify(Array.isArray(stored) ? names : packPoisons(names));
const listReviewIds = dir => readdirSync(dir).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)).filter(reviewId);
function poisonNames(path) {
  try { return readdirSync(`${path}.poison`).sort(); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}
function poison(path) {
  try {
    mkdirSync(`${path}.poison`, { recursive: true });
    // Unique, create-only markers cannot lose a failure racing a backfill or another writer.
    writeFileSync(join(`${path}.poison`, randomUUID()), '', { flag: 'wx' });
  } catch { /* The reader's stat-only snapshot check also detects a lost append. */ }
}
function listing(runsDir, list, stat) {
  return list(runsDir).filter(reviewId).sort().map(id => {
    const metadata = stat(id), mtimeMs = metadata.mtimeMs;
    if (!Number.isFinite(mtimeMs)) throw Error('unreadable review mtime');
    // Run-store writes use atomic replacement. File identity detects a missed append
    // even when a replacement preserves a coarse/old mtime and poison creation failed.
    const identity = [metadata.dev, metadata.ino, metadata.size, metadata.ctimeMs, metadata.birthtimeMs].map(value => value ?? null);
    return { id, mtimeMs, identity };
  });
}
function readRecord(runsDir, id) {
  const parsed = parseRunRecord(readFileSync(join(runsDir, `${id}.json`), 'utf8'));
  if (!parsed.ok) throw Error(parsed.reason);
  return parsed.record;
}
function recordKey(record, id) {
  assertReviewRunEvidence(record);
  const key = keyOf(record?.input?.repo, record?.input?.pr);
  if (record?.id !== id || record.op !== 'review-pr' || !key) throw Error('unverified backfill record');
  return key;
}
function readIndexedRuns(runsDir, repo, pr, full, {
  list = listReviewIds, stat = id => statSync(join(runsDir, `${id}.json`)),
  read = id => readRecord(runsDir, id),
} = {}) {
  try {
    const path = reviewRunIndexPath(runsDir), loaded = load(path), index = full ? loaded.fullReviewRuns : loaded, proof = index?.completeness;
    const key = keyOf(repo, pr);
    if (!key || !validEntries(index?.entries)) return null;
    const rows = index.entries[key] ?? [];
    if (full && (!hasFullEntriesProof(index) || proof?.validationVersion !== FULL_VALIDATION_VERSION || proof?.all !== true || !Array.isArray(index.evicted)
      || index.evicted.some(key => typeof key !== 'string') || index.evicted.includes(key)
      || (Object.hasOwn(index.entries, key) && rows.length === 0))) return null;
    if (!proof || !Number.isFinite(proof.completeThroughMtimeMs)
      || (!full && (!Array.isArray(proof.keys) || proof.keys.length > MAX_KEYS || !proof.keys.includes(key)))
      || !samePoisons(proof.poisons, poisonNames(path))) return null;
    const files = unpackRows(path, full ? 'files-full' : 'files-open', proof.files);
    if (!Array.isArray(files) || !files.every(row => reviewId(row?.id) && Number.isFinite(row.mtimeMs))) return null;
    const seen = new Map(files.map(row => [row.id, JSON.stringify(row)]));
    const indexed = new Map(rows.map(row => [row.id, row.mtimeMs]));
    let unknownReads = 0;
    for (const row of listing(runsDir, list, stat)) {
      if (indexed.get(row.id) === row.mtimeMs && seen.get(row.id) === JSON.stringify(row)) continue;
      if (seen.get(row.id) === JSON.stringify(row) && row.mtimeMs <= proof.completeThroughMtimeMs) continue;
      // Negative proofs remain stat-only: every unindexed change needs a full pass.
      if (full || unknownReads++ >= 20) return null;
      if (recordKey(read(row.id), row.id) === key) return null;
      if (JSON.stringify(row) !== JSON.stringify(listing(runsDir, () => [row.id], stat)[0])) return null;
    }
    if (!samePoisons(proof.poisons, poisonNames(path))) return null;
    return rows.map(row => row.id);
  } catch { return null; }
}

/** Positive hints preserve the original empty-array fallback contract. */
export function readReviewRunIndex(runsDir, repo, pr, options) {
  return readIndexedRuns(runsDir, repo, pr, false, options) ?? [];
}
/** A negative proof needs a full-store watermark; null means use the bounded scan. */
export function readCompleteReviewRunsForPr(runsDir, repo, pr, options) {
  return readIndexedRuns(runsDir, repo, pr, true, options);
}
/**
 * Which of these records may a name scan leave unread? Only those the full backfill read and validated at the
 * exact current file identity and found to belong to another PR. It never says anything about this PR's own
 * records: those, and every new, changed or unverified record, are still read. Any doubt returns no record.
 * Returns id -> the verified `{ id, mtimeMs, identity }`.
 */
export function readVerifiedOtherPrRecords(runsDir, repo, pr, ids, {
  stat = id => statSync(join(runsDir, `${id}.json`)),
} = {}) {
  const skip = new Map();
  try {
    const path = reviewRunIndexPath(runsDir), wanted = keyOf(repo, pr)?.toLowerCase();
    const state = load(path).fullReviewRuns?.backfill;
    if (!wanted || state?.version !== 3 || state.validationVersion !== FULL_VALIDATION_VERSION) return skip;
    const verified = unpackRows(path, 'verified', state.verified);
    if (!Array.isArray(verified) || sha256(JSON.stringify(verified)) !== state.verifiedDigest) return skip;
    const byId = new Map(verified.map(row => [row.id, row]));
    for (const id of ids) {
      if (!byId.has(id)) continue;
      const { key: owner, ...row } = byId.get(id);
      const [ownerRepo, ownerPr] = String(owner).split('#');
      const other = keyOf(ownerRepo, ownerPr)?.toLowerCase();
      // A filename that names a PR must agree with the payload; a disagreement is read, and holds.
      const named = NAME_RE.exec(id);
      if (!other || other === wanted
        || (named && (Number(named[1]) === Number(pr) || Number(named[1]) !== Number(ownerPr)))) continue;
      const current = listing(runsDir, () => [id], stat)[0];
      if (current?.identity.every(Number.isFinite) && JSON.stringify(current) === JSON.stringify(row)) skip.set(id, current);
    }
  } catch { return new Map(); }
  return skip;
}

function add(index, key, row) {
  if (!reviewId(row.id) || !Number.isFinite(row.mtimeMs)) throw Error('invalid review index metadata');
  // Empty is a persistent overflow sentinel: never silently drop a possibly newer review.
  if (Object.hasOwn(index, key) && index[key].length === 0) return;
  const entries = (index[key] ?? []).filter(entry => entry.id !== row.id).concat(row);
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs || a.id.localeCompare(b.id));
  index[key] = entries.length > MAX_IDS ? [] : entries;
  if (Object.keys(index).length > MAX_KEYS) {
    const oldest = Object.keys(index).sort((a, b) => (index[a][0]?.mtimeMs ?? -Infinity) - (index[b][0]?.mtimeMs ?? -Infinity))[0];
    delete index[oldest];
    return oldest;
  }
}
/** One shared backfill budget for the existing drain tick, never one batch per PR/repo. */
export function backfillOpenReviewRuns(context, { runsDir, localSlug, ...options } = {}) {
  if (!context?.contextComplete || !(context.prsByRepo instanceof Map)) return { complete: false, parsed: 0 };
  const openPrs = new Set();
  for (const [repo, prs] of context.prsByRepo) for (const pr of prs) {
    const key = keyOf(repo || localSlug, pr.number);
    if (key) openPrs.add(key);
  }
  return backfillReviewRunIndex({ ...options, runsDir, openPrs });
}
/** Every review-pr record write, including initial/pending/resumed writes, updates discovery.
 * Lock contention and IO failures are soft; the run itself has already been persisted.
 */
export function appendReviewRunIndex(record, runsDir, mtimeMs) {
  const key = keyOf(record.input?.repo, record.input?.pr);
  if (!key || record.op !== 'review-pr' || !reviewId(record.id)) return false;
  const path = reviewRunIndexPath(runsDir);
  try {
    mtimeMs ??= statSync(join(runsDir, `${record.id}.json`)).mtimeMs;
    return withFileLock(`${path}.lock`, () => {
      let index;
      try { index = load(path); } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        index = { version: 2, entries: {} };
      }
      if (add(index.entries, key, { id: record.id, mtimeMs })) {
        // Eviction can discard a newer rejection while a later append recreates
        // the key with only an older acceptance. Only backfill restores completeness.
        delete index.completeness;
      }
      if (index.fullReviewRuns) {
        const full = index.fullReviewRuns;
        if (!validEntries(full.entries) || !Array.isArray(full.evicted)) throw Error('invalid full review index');
        const proven = full.completeness?.validationVersion === FULL_VALIDATION_VERSION && hasFullEntriesProof(full);
        const evicted = add(full.entries, key, { id: record.id, mtimeMs });
        if (evicted && !full.evicted.includes(evicted)) full.evicted.push(evicted);
        // Withdraw a sound proof this write outdates. A proof that was already broken stays, so that
        // the backfill sees it and verifies every record again.
        if (proven && !hasFullEntriesProof(full)) delete full.completeness;
      }
      writeBounded(path, index);
      return true;
    }, { timeoutMs: 0 });
  } catch { poison(path); return false; }
}
// Both backfills retain only payloads verified against the current file identity.
// A bad unchanged file cools down while other candidates continue making progress.
function stageReviewRuns(state, { path, runsDir, files, read, stat, now, warn, maxParses }) {
  if (state?.version !== 3 || state.validationVersion !== FULL_VALIDATION_VERSION || !Array.isArray(state.verified) || !state.blocked
    || typeof state.blocked !== 'object' || Array.isArray(state.blocked)
    || !(Array.isArray(state.poisons) || typeof state.poisons?.digest === 'string')
    || new Set(state.verified.map(row => row?.id)).size !== state.verified.length
    || !state.verified.every(row => reviewId(row?.id) && Number.isFinite(row.mtimeMs)
      && Array.isArray(row.identity) && row.identity.length === 5 && keyOf(...String(row.key).split('#')))) {
    state = { version: 3, validationVersion: FULL_VALIDATION_VERSION, verified: [], blocked: {}, poisons: packPoisons(poisonNames(path)) };
  }
  if (Array.isArray(state.poisons)) state.poisons = packPoisons(state.poisons);
  const snapshots = new Map(files.map(row => [row.id, JSON.stringify(row)]));
  state.verified = state.verified.filter(({ key, ...row }) => snapshots.get(row.id) === JSON.stringify(row));
  for (const [id, blocked] of Object.entries(state.blocked)) {
    if (snapshots.get(id) !== blocked.snapshot) delete state.blocked[id];
  }
  const verified = new Set(state.verified.map(row => row.id));
  const batch = files.filter(row => !verified.has(row.id)
    && !(state.blocked[row.id]?.retryAt > now())).slice(0, maxParses);
  let parsed = 0;
  for (const row of batch) {
    try {
      parsed++;
      const key = recordKey(read(row.id), row.id);
      if (JSON.stringify(row) !== JSON.stringify(listing(runsDir, () => [row.id], stat)[0])) throw Error('review record changed during read');
      state.verified.push({ ...row, key });
      delete state.blocked[row.id];
    } catch (error) {
      state.blocked[row.id] = { snapshot: JSON.stringify(row), retryAt: now() + 60_000 };
      warn(`review run index backfill blocked at ${row.id}: ${error.message}; bounded scan still applies; HOLD on scan-capped and inspect omitted runs`);
      return { state, complete: false, parsed };
    }
  }
  return { state, parsed, complete: state.verified.length === files.length && Object.keys(state.blocked).length === 0 };
}

/** Caller supplies the live open set: qualified repo#PR keys, or numbers with `repo`.
 * Cursor and staging survive daemon restarts. No partial pass is published. Unreadable
 * candidate records abort the batch, leaving the normal fail-closed scan in charge.
 */
export function backfillReviewRunIndex({ runsDir, repo, openPrs, maxParses = 50,
  list = listReviewIds,
  read = id => readRecord(runsDir, id),
  stat = id => statSync(join(runsDir, `${id}.json`)), now = Date.now,
  warn = message => console.warn(message) } = {}) {
  const path = reviewRunIndexPath(runsDir), statePath = `${path}.backfill`;
  // Count before entering payload IO so throws (including staging/persistence failures)
  // cannot refund reads to the drain tick's second backfill.
  let parsed = 0;
  const countedRead = id => { parsed++; return read(id); };
  try {
    if (!Number.isSafeInteger(maxParses) || maxParses < 1 || maxParses > 300) throw Error('invalid backfill budget');
    const keys = [...openPrs].map(pr => repo ? keyOf(repo, pr) : pr).filter(Boolean).sort();
    if (keys.length > MAX_KEYS) throw Error('open PR set oversized; inspect omitted runs manually');
    mkdirSync(dirname(path), { recursive: true });
    return withFileLock(`${path}.lock`, () => {
      let state;
      try { state = readJson(statePath, STATE_MAX_BYTES); } catch { /* start a pass */ }
      const files = listing(runsDir, list, stat);
      if (files.length > MAX_RECORDS) throw Error('review index snapshot oversized; inspect omitted runs manually');
      const staged = stageReviewRuns(state, { path, runsDir, files, read: countedRead, stat, now, warn, maxParses });
      state = staged.state;
      const { complete } = staged;
      if (complete) {
        if (JSON.stringify(files) !== JSON.stringify(listing(runsDir, list, stat))) {
          writeBounded(statePath, state, STATE_MAX_BYTES);
          throw Error('review listing changed during backfill');
        }
        // Replace, rather than merge, every rebuilt key. Only this complete pass clears poison.
        const entries = {};
        const wanted = new Set(keys);
        for (const { id, mtimeMs, key } of state.verified) if (wanted.has(key)) add(entries, key, { id, mtimeMs });
        for (const key of keys) entries[key] ??= [];
        const completeThroughMtimeMs = files.reduce((max, row) => Math.max(max, row.mtimeMs), 0);
        let previous;
        try { previous = load(path); } catch { /* hints can be rebuilt */ }
        writeBounded(path, { version: 2, entries,
          ...(previous?.fullReviewRuns ? { fullReviewRuns: previous.fullReviewRuns } : {}),
          completeness: { keys, files: packRows(path, 'files-open', files), completeThroughMtimeMs, poisons: state.poisons } });
        state = {};
      }
      writeBounded(statePath, state, STATE_MAX_BYTES);
      return { complete, parsed };
    }, { timeoutMs: 0 });
  } catch (error) {
    warn(`review run index backfill unavailable: ${error.message}; bounded scan still applies; HOLD on scan-capped and inspect omitted runs`);
    return { complete: false, parsed };
  }
}

/** Full-store backfill, with its verified staging state in the index itself. Payload work is bounded
 * per tick; listings are stat-only. Open-PR hint refreshes preserve this plane.
 */
export function backfillAllReviewRuns({ runsDir, maxParsesPerCall = 50,
  list = listReviewIds, stat = id => statSync(join(runsDir, `${id}.json`)),
  read = id => {
    const parsed = parseRunRecord(readFileSync(join(runsDir, `${id}.json`), 'utf8'));
    if (!parsed.ok) throw Error(parsed.reason);
    return parsed.record;
  }, now = Date.now, warn = message => console.warn(message) } = {}) {
  const path = reviewRunIndexPath(runsDir);
  let parsed = 0;
  const countedRead = id => { parsed++; return read(id); };
  try {
    if (!Number.isSafeInteger(maxParsesPerCall) || maxParsesPerCall < 1 || maxParsesPerCall > 300) throw Error('invalid backfill budget');
    mkdirSync(dirname(path), { recursive: true });
    return withFileLock(`${path}.lock`, () => {
      let index;
      try { index = load(path); } catch { index = { version: 2, entries: {} }; }
      const files = listing(runsDir, list, stat), poisons = poisonNames(path);
      if (files.length > MAX_RECORDS) throw Error('review index snapshot oversized; inspect omitted runs manually');
      const full = index.fullReviewRuns, proof = full?.completeness;
      const sound = validEntries(full?.entries) && hasFullEntriesProof(full) && Array.isArray(full.evicted) && proof?.all === true
        && proof.validationVersion === FULL_VALIDATION_VERSION && Number.isFinite(proof.completeThroughMtimeMs);
      const published = () => {
        try { return JSON.stringify(unpackRows(path, 'files-full', proof.files)) === JSON.stringify(files); }
        catch { return false; }
      };
      // A pass is complete only with the table the name scan can use. An older index has the proof without it.
      const tabled = () => {
        const table = full.backfill;
        if (table?.done !== true || table.version !== 3 || table.validationVersion !== FULL_VALIDATION_VERSION) return false;
        try {
          const rows = unpackRows(path, 'verified', table.verified);
          return rows.length === files.length && sha256(JSON.stringify(rows)) === table.verifiedDigest;
        } catch { return false; }
      };
      if (sound && samePoisons(proof.poisons, poisons) && published() && tabled()) return { complete: true, parsed };
      // While the table is rebuilt a sound proof stays; readers still compare it with every current file.
      const held = sound ? { completeness: proof } : {};
      // What was verified is kept across passes. A published proof that no longer checks out, or a table without
      // its matching digest, is dropped: every record is then verified again.
      let prior;
      if (full?.backfill && (!proof || sound)) {
        try {
          const verified = unpackRows(path, 'verified', full.backfill.verified);
          if (sha256(JSON.stringify(verified)) === full.backfill.verifiedDigest) {
            prior = { ...full.backfill, verified };
          }
        } catch { /* verify again */ }
      }
      // After a finished pass this is a new one: it answers for the markers present now.
      if (prior?.done) { delete prior.done; prior.poisons = packPoisons(poisons); }
      const staged = stageReviewRuns(prior, {
        path, runsDir, files, read: countedRead, stat, now, warn, maxParses: maxParsesPerCall,
      });
      const { state, complete } = staged;
      // Keep the cursor as diagnostic metadata; verified identities drive resumption.
      state.after = state.verified.at(-1)?.id ?? '';
      const kept = () => ({ ...state, verified: packRows(path, 'verified', state.verified),
        verifiedDigest: sha256(JSON.stringify(state.verified)) });
      if (complete) {
        if (JSON.stringify(files) !== JSON.stringify(listing(runsDir, list, stat))) {
          index.fullReviewRuns = { entries: full?.entries ?? {}, evicted: full?.evicted ?? [], ...held, backfill: kept() };
          writeBounded(path, index);
          throw Error('review listing changed during backfill');
        }
        const entries = {}, evicted = [];
        for (const { key, id, mtimeMs } of state.verified) {
          const lost = add(entries, key, { id, mtimeMs });
          if (lost && !evicted.includes(lost)) evicted.push(lost);
        }
        state.done = true;
        index.fullReviewRuns = { entries, evicted,
          completeness: { validationVersion: FULL_VALIDATION_VERSION, all: true,
            files: packRows(path, 'files-full', files), poisons: state.poisons,
            entriesDigest: fullEntriesDigest({ entries, evicted }),
            completeThroughMtimeMs: files.reduce((max, row) => Math.max(max, row.mtimeMs), 0) },
          backfill: kept() };
      } else {
        index.fullReviewRuns = { entries: full?.entries ?? {}, evicted: full?.evicted ?? [], ...held, backfill: kept() };
      }
      writeBounded(path, index);
      return { complete, parsed };
    }, { timeoutMs: 0 });
  } catch (error) {
    warn(`full review run index backfill unavailable: ${error.message}; bounded scan still applies; HOLD on scan-capped and inspect omitted runs`);
    return { complete: false, parsed };
  }
}
