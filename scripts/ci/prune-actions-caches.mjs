#!/usr/bin/env node
/**
 * prune-actions-caches: prune obsolete GitHub Actions caches.
 *
 * CodeQL default setup writes a ~1.7 GB `codeql-overlay-base-database-...` cache
 * on every main push; only the newest one per (ref, language) is useful. TRAP
 * caches (`codeql-trap-...`) follow the same policy, independently of overlays.
 * This deletes older caches plus non-npm caches that belong to closed PR refs.
 * A cache of any kind that nothing has read for 7 days goes too, on every ref: that is
 * the repository's own cache retention, which GitHub applies late (caches unread for 18
 * days were still listed on 2027-01-02). Those are the caches closed PRs, finished
 * merge-queue refs and deleted lanes leave behind. Other npm `node-cache-*` caches are
 * kept, and a cache whose last read is unknown is not "unread". Malformed cache records are skipped;
 * bad enumeration responses, invalid timestamps on any remaining record, or
 * missing open-PR evidence block the entire batch before any DELETE.
 *
 * Usage: node scripts/ci/prune-actions-caches.mjs [--apply] [--repo=owner/name]
 *   --require-candidates: fail if no pruning candidate is found (live dry-run gate).
 *   --verify-acceptance: after --apply, require every remaining size_in_bytes to
 *     be a safe non-negative integer, their sum strictly below 4000000000 bytes,
 *     and every pre-run npm id read within 7 days (or with an unknown last read) still present. A failed check needs operator
 *     inspection; retention alone cannot guarantee a byte budget, and concurrent
 *     expiry/eviction can remove npm IDs.
 * Default is a dry run. Uses the `gh` CLI (GH_BIN overrides the binary, for tests).
 */
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// schema-componentsHash-language-CodeQLVersion-commit-runId-attempt
const OVERLAY = /^codeql-overlay-base-database-\d+-[0-9a-f]{16}-(?<lang>[a-z][a-z0-9+-]*?)-\d+\.\d+\.\d+(?:-[0-9a-z.]+)?-[0-9a-f]{40}-\d+-\d+(?![\s\S])/i;
// TRAP keys carry schema-CodeQLVersion-language, then opaque cache identity.
// Enumerate languages to keep the hyphen in c-cpp unambiguous; unfamiliar formats
// remain unmatched and are retained outside closed PRs.
const TRAP = /^codeql-trap-\d+-\d+\.\d+\.\d+-(?<lang>actions|c-cpp|cpp|csharp|go|java|javascript|python|ruby|rust|swift)-[a-z0-9][a-z0-9._-]*(?![\s\S])/i;

export function overlayLanguage(key) {
  const m = OVERLAY.exec(String(key));
  return m ? m.groups.lang.toLowerCase() : null;
}

function retentionGroup(key) {
  const overlay = overlayLanguage(key);
  if (overlay) return { kind: 'overlay', lang: overlay };
  const trap = TRAP.exec(key);
  return trap ? { kind: 'TRAP', lang: trap.groups.lang.toLowerCase() } : null;
}

const prNumber = (ref) => {
  const m = /^refs\/pull\/(\d+)\//.exec(String(ref));
  return m ? Number(m[1]) : null;
};

const validCache = (c) =>
  c && Number.isInteger(c.id) && typeof c.key === 'string' && typeof c.ref === 'string';
const time = (c) => Date.parse(c.created_at);
export const UNREAD_DAYS = 7;
const unread = (c, now) => now - Date.parse(c.last_accessed_at) > UNREAD_DAYS * 86_400_000;

/**
 * @param {Array<{id:number,key:string,ref:string,created_at:string,last_accessed_at?:string}>} caches
 * @param {Set<number>|null} openPrs open PR numbers; null/absent means unknown,
 *   so no cache is deleted (fail closed).
 * @param {number} now
 * @returns {Array<{id:number,key:string,reason:string}>}
 */
export function selectCachesToDelete(caches, openPrs = null, now = Date.now()) {
  const out = [];
  const list = caches.filter(validCache);
  if (!(openPrs instanceof Set) || list.some((c) => !Number.isFinite(time(c)))) return [];
  const newest = new Map();
  for (const c of list) {
    const group = retentionGroup(c.key);
    if (!group) continue;
    const k = `${c.ref}\n${group.kind}\n${group.lang}`;
    const cur = newest.get(k);
    if (!cur || time(c) > time(cur)) newest.set(k, c);
  }
  for (const c of list) {
    if (unread(c, now)) {
      out.push({ id: c.id, key: c.key, reason: `not read since ${c.last_accessed_at} on ${c.ref}` });
      continue;
    }
    if (c.key.startsWith('node-cache-')) continue;
    const pr = prNumber(c.ref);
    if (pr !== null) {
      if (!openPrs.has(pr)) out.push({ id: c.id, key: c.key, reason: `closed PR #${pr}` });
      if (!openPrs.has(pr)) continue;
    }
    const group = retentionGroup(c.key);
    if (!group) continue;
    if (newest.get(`${c.ref}\n${group.kind}\n${group.lang}`).id !== c.id) {
      out.push({ id: c.id, key: c.key, reason: `older codeql ${group.kind} (${group.lang}) on ${c.ref}` });
    }
  }
  return out;
}

const GH = process.env.GH_BIN || 'gh';
function gh(args) {
  const r = spawnSync(GH, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`gh ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout;
}

export function parseCaches(raw) {
  const pages = JSON.parse(raw);
  if (!Array.isArray(pages) || !pages.length) throw new Error('caches response is not a nonempty array of pages');
  return pages.flatMap((p) => {
    if (!p || !Array.isArray(p.actions_caches)) throw new Error('page without actions_caches');
    return p.actions_caches;
  });
}

export function parseOpenPrs(raw) {
  const pages = JSON.parse(raw);
  if (!Array.isArray(pages) || !pages.length || pages.some((p) => !Array.isArray(p))) {
    throw new Error('pulls response is not a nonempty array of array pages');
  }
  const nums = pages.flat().map((p) => p?.number);
  if (nums.some((n) => !Number.isInteger(n))) throw new Error('pull record without a numeric number');
  return new Set(nums);
}

function main() {
  const argv = process.argv.slice(2);
  const apply = argv.includes('--apply');
  const verifyAcceptance = argv.includes('--verify-acceptance');
  if (verifyAcceptance && !apply) throw new Error('--verify-acceptance requires --apply');
  const repo = (argv.find((a) => a.startsWith('--repo=')) || '').slice(7) || process.env.GITHUB_REPOSITORY;
  if (!repo) throw new Error('--repo=owner/name or GITHUB_REPOSITORY required');
  const caches = parseCaches(gh(['api', '--paginate', '--slurp', `repos/${repo}/actions/caches?per_page=100`]));
  const open = parseOpenPrs(gh(['api', '--paginate', '--slurp', `repos/${repo}/pulls?state=open&per_page=100`]));
  if (caches.filter(validCache).some((c) => !Number.isFinite(time(c)))) throw new Error('Invalid cache timestamp; no caches deleted');
  const now = Date.now();
  const doomed = selectCachesToDelete(caches, open, now);
  if (argv.includes('--require-candidates') && !doomed.length) throw new Error('No pruning candidates; inspect the live cache inventory');
  for (const d of doomed) {
    console.log(`${apply ? 'delete' : 'would delete'} ${d.id} ${d.key} (${d.reason})`);
    if (apply) gh(['api', '-X', 'DELETE', `repos/${repo}/actions/caches/${d.id}`]);
  }
  console.log(`${doomed.length} of ${caches.length} caches ${apply ? 'deleted' : 'selected (dry run)'}`);
  if (verifyAcceptance) {
    const after = parseCaches(gh(['api', '--paginate', '--slurp', `repos/${repo}/actions/caches?per_page=100`]));
    let bytes = 0;
    for (const cache of after) {
      const size = cache?.size_in_bytes;
      if (!Number.isSafeInteger(size) || size < 0 || !Number.isSafeInteger(bytes + size)) {
        throw new Error('Acceptance failed: every remaining cache size and their sum must be safe non-negative integers; inspect retained caches');
      }
      bytes += size;
    }
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes >= 4_000_000_000) {
      throw new Error('Acceptance failed: cache usage must be known and below 4000000000 bytes; inspect retained caches');
    }
    // By each record itself, never by what was selected: a wrong pick has to fail here.
    const npmIds = caches.filter(validCache).filter((c) => c.key.startsWith('node-cache-') && !unread(c, now)).map((c) => c.id);
    const remaining = new Set(after.filter(validCache).map((c) => c.id));
    if (npmIds.some((id) => !remaining.has(id))) throw new Error('Acceptance failed: pre-run npm cache IDs missing; inspect eviction/expiry');
    console.log(`Acceptance passed: ${bytes} bytes < 4000000000; all ${npmIds.length} kept npm cache IDs remain`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (e) {
    console.error(String(e.message || e));
    process.exit(1);
  }
}
