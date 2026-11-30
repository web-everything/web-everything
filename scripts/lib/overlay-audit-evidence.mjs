/** Canonical, exact-head evidence for standing overlay admission and inspection. */
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { readPlatformPreferences } from './policy-cascade.mjs';
import { readAuditSettings, resolveAuditRecordPath } from '../operations/codex-audit-io.mjs';
import { readStore, storePath, validateEntry, withdrawnRevocations } from '../operations/ruled-weakened-store.mjs';
import { jsonLines, canonicalAuditEvidence, mergeRuledWeakened, safeRegistrationRef } from '../operations/prototype-load.mjs';
import { QUESTION_HASH, findAudit, isAcceptedQuestionHash, resolvePriorQuestionHashes } from '../operations/codex-audit.mjs';

const fullSha = value => typeof value === 'string' && /^[a-f0-9]{40}(?![\s\S])/i.test(value);
const prototypeSettingsPath = fileURLToPath(new NodeURL('../settings/prototype-load.json', import.meta.url));
const validTime = (at, now) => typeof at === 'string' && Number.isFinite(Date.parse(at))
  && Number.isFinite(now) && Date.parse(at) <= now + 5 * 60 * 1000;
const auditShape = record => record && typeof record === 'object' && !Array.isArray(record)
  && fullSha(record.head) && fullSha(record.base) && typeof record.at === 'string'
  && ['NOT WEAKENED', 'WEAKENED'].includes(record.verdict)
  && Array.isArray(record.findings) && record.findings.every(f => typeof f === 'string');
// Main's overlay reader derives a file from a clone; an inventory must read each discovered file directly.
export function overlayDir(env = process.env) {
  const override = env.WE_DAEMON_OVERLAY_DIR;
  return (typeof override === 'string' && override.trim()) || join(env.HOME || homedir(), '.claude', 'daemon-overlays');
}
export function readInventoryState(file) {
  try {
    const state = JSON.parse(readFileSync(file, 'utf8'));
    if (!state || typeof state.clone !== 'string' || !state.clone.trim() || !Array.isArray(state.overlays)
      || state.overlays.some(entry => !entry || typeof entry !== 'object'
        || (entry.sha !== undefined && !fullSha(entry.sha)))) return { corrupt: true };
    return state;
  } catch { return { corrupt: true }; }
}
/** Name the evidence an operator must supply. */
export function describeMissing(sha) {
  return `no NOT WEAKENED canonical audit record and no waiver in ruled-weakened.jsonl or prototypeLoad.ruledWeakened settings for ${typeof sha === 'string' ? sha : 'invalid SHA'}`;
}

/** Read-only canonical coverage; unknown Git state grants no coverage. Never fetches. */
export function mainCovers(base, { cwd = process.cwd(), env = process.env } = {}) {
  if (!fullSha(base)) return false;
  try {
    const result = spawnSync('git', ['merge-base', '--is-ancestor', base, 'origin/main'], {
      cwd, env: { ...env, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' },
      encoding: 'utf8', timeout: 15000, maxBuffer: 65536,
    });
    return !result.error && result.status === 0;
  } catch { return false; }
}

/** Canonical evaluation. Supplying covers keeps evaluation pure; default IO is read-only Git. */
export function auditEvidenceFor(sha, { auditRecords = [], waivers = [], auditError = false, waiverError = false, ref, covers = mainCovers, now = Date.now() } = {}) {
  const missing = { ok: false, kind: 'missing', detail: describeMissing(sha) };
  const damaged = { ok: false, kind: 'damaged', detail: 'malformed or unreadable evidence; repair the ledger before registration' };
  // Damaged records require ledger repair; dropping them could conceal negative evidence.
  if (auditError || !fullSha(sha) || !Array.isArray(auditRecords) || !auditRecords.every(auditShape)) return damaged;
  const weakened = { ok: false, kind: 'weakened', detail: `unwaived WEAKENED canonical audit record for ${sha}` };
  const records = auditRecords.map(record => ({ ...record, head: record.head.toLowerCase(), base: record.base.toLowerCase() }));
  const priorQuestionHashes = resolvePriorQuestionHashes();
  const options = { questionHash: QUESTION_HASH, priorQuestionHashes, now };
  for (const [index, record] of records.entries()) {
    if (record.head !== sha.toLowerCase() || record.base === record.head || record.verdict !== 'WEAKENED'
      || !isAcceptedQuestionHash(record.questionHash, { priorQuestionHashes, now,
        at: Number.isFinite(Date.parse(record.at)) ? record.at : undefined })
      || findAudit([record], { ...options, head: record.head, base: record.base })) continue;
    const later = findAudit(records.slice(index + 1), { ...options, head: record.head, base: record.base });
    // An unusable negative still vetoes an older pass, until a usable re-audit supersedes it.
    if (!later || (record.questionHash === QUESTION_HASH && later.questionHash !== QUESTION_HASH)) return weakened;
  }
  const covered = base => { try { return !!covers(base); } catch { return false; } };
  const evaluate = ruledWeakened => canonicalAuditEvidence(records, sha, covered, null, { ruledWeakened, priorQuestionHashes, now });
  const verdict = evaluate();
  if (verdict.ok) return { ok: true, kind: 'audit', detail: `NOT WEAKENED canonical audit record for ${sha}` };
  if (waiverError) return damaged;
  for (const entry of Array.isArray(waivers) ? waivers : []) {
    // Layer identifies provenance; every waiver otherwise follows the ledger schema.
    const settingsWaiver = entry?.layer === 'tool' || entry?.layer === 'platform';
    const { layer, ...record } = entry ?? {};
    if (!validTime(entry?.at, now)) continue;
    if (!validateEntry(settingsWaiver ? record : entry)
      || !fullSha(entry.sha) || entry.ref !== ref || entry.sha.toLowerCase() !== sha.toLowerCase()) continue;
    if (evaluate({ record: entry, ruledWeakened: entry }).ok)
      return { ok: true, kind: 'waiver', detail: `waiver in ${settingsWaiver ? `${entry.layer} prototypeLoad.ruledWeakened settings` : 'ruled-weakened.jsonl'} for ${ref} ${sha}` };
  }
  return verdict.reason === 'weakened' ? weakened : missing;
}

// A present settings value of the wrong shape may hide a shadowing waiver: it is damage, never an empty layer.
// So is an entry whose ref, SHA or ruling cannot be read exactly: it cannot say which lower waiver it shadows.
const isSection = value => !!value && typeof value === 'object' && !Array.isArray(value);
const identifiable = entry => isSection(entry) && safeRegistrationRef(entry.ref) && fullSha(entry.sha)
  && typeof entry.ruling === 'string' && /^[\x21-\x7e]+(?![\s\S])/.test(entry.ruling);
function waiverList(section) {
  if (!isSection(section)) throw new TypeError('waiver settings section is not an object');
  const list = section.ruledWeakened === undefined ? [] : section.ruledWeakened;
  if (!Array.isArray(list) || !list.every(identifiable)) throw new TypeError('ruledWeakened is not a list of identifiable entries');
  return list;
}

/** Read settings and shared ledgers using their existing readers/resolvers. Unreadable evidence grants nothing. */
export function loadAuditEvidence({ env = process.env, fs = { readFileSync }, cwd = process.cwd(), now = Date.now() } = {}) {
  let auditRecords = [], waivers = [], auditError = false, waiverError = false;
  if (typeof env.HOME !== 'string' || !env.HOME.trim()) return { auditRecords, waivers };
  try {
    const path = resolveAuditRecordPath(readAuditSettings((path, encoding) => fs.readFileSync(path, encoding)), { home: env.HOME, cwd });
    const body = fs.readFileSync(path, 'utf8');
    const records = jsonLines(body);
    if (records.length === body.split(/\r?\n/).filter(line => line.trim()).length) auditRecords = records;
    else auditError = true;
  } catch (error) { auditError = error.code !== 'ENOENT'; }
  try {
    let damaged = false;
    const store = readStore({ path: storePath(env), fs, warn: () => { damaged = true; } });
    if (store.error) damaged = true;
    const revoked = withdrawnRevocations({ env, fs, warn: message => {
      damaged = true;
      console.warn(`${message}; no waiver evidence admitted until the request log is repaired.`);
    } });
    waiverError = damaged;
    if (!damaged) {
      const platform = readPlatformPreferences({ env, readFile: (path, encoding) => fs.readFileSync(path, encoding) });
      if (platform.errors.length) return { auditRecords, waivers: [], ...(auditError ? { auditError } : {}), waiverError: true };
      let toolSettings = {};
      try { toolSettings = JSON.parse(fs.readFileSync(prototypeSettingsPath, 'utf8')); }
      catch (error) {
        // Only absence permits fallback; unreadable settings may conceal a shadowing waiver.
        if (error?.code !== 'ENOENT') throw error;
      }
      const toolList = waiverList(toolSettings);
      // Only an unset layer is absent; a null one is damage.
      const platformList = waiverList(platform.prefs.prototypeLoad === undefined ? {} : platform.prefs.prototypeLoad);
      const merged = mergeRuledWeakened(platformList, toolList, console.warn);
      // Keep the loader's tool > platform > store precedence for the same ref/SHA/ruling. Shadowing uses
      // EVERY higher-priority entry as written, including ones the merge drops as malformed, so an invalid or
      // revoked one shadows the lower layer instead of unlocking it.
      const key = entry => JSON.stringify([entry.ref, String(entry.sha).toLowerCase(), entry.ruling]);
      const seen = new Set([...toolList, ...platformList].map(key));
      waivers = merged.filter(entry => (!Object.hasOwn(entry, 'at') || validTime(entry.at, now)) && !revoked(entry));
      if (!store.error) waivers = [...waivers, ...store.entries.filter(entry => validTime(entry.at, now) && !revoked(entry) && !seen.has(key(entry)))];
    }
  } catch {
    waivers = []; waiverError = true;
    console.warn('WARNING: no waiver admitted: waiver settings or ledgers are unreadable or malformed. Repair prototype-load settings, platform preferences or the waiver ledgers.');
  }
  return { auditRecords, waivers, ...(auditError ? { auditError } : {}), ...(waiverError ? { waiverError } : {}) };
}
