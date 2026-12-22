/**
 * Remote standards result contract: only a matching receipt and snapshot proof for
 * every incomplete-input signal can keep a Mesa result. Failed reads never prove
 * absence; unproven output falls back locally as incomplete-standards-inputs.
 */
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {REPO_ROOTS} from '../lib/citation-check.mjs';
import {TRUST_CHAIN_TIER_FILES} from '../lib/trust-chain-tier.mjs';

export const INCOMPLETE_SIGNAL = /\bskipp(?:ing|ed)\b|\bno-scope\b|\bENOENT\b|no changed tier lines; nothing to attribute/i;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const flat = text => String(text).replace(/\s+/g, ' ');

// Capture once before manifest construction. Unknown lookups disable P2 only.
export async function captureAbsentRepos(cwd, stat) {
  try {
    const absent = [];
    for (const prefix of ['fui:', 'plateau:']) {
      const gone = await stat(resolve(cwd, REPO_ROOTS[prefix])).then(() => false, error => {
        if (error?.code === 'ENOENT') return true;
        throw error;
      });
      if (gone) absent.push(prefix);
    }
    return Object.freeze(absent);
  } catch { return null; }
}

// Only an empty successful listing proves absence; all other failures throw.
export async function readCommitBlob({exec, cwd, commit, path}) {
  const listed = await exec({file:'git', args:['ls-tree', '-z', commit, '--', path], cwd});
  if (listed?.code !== 0) throw new Error('commit listing failed');
  const row = Buffer.from(listed.stdout).toString('utf8');
  if (row === '') return null;
  const match = /^100(?:644|755) blob ([a-f0-9]{40}(?:[a-f0-9]{24})?)\t([^\0]+)\0$/.exec(row);
  if (!match || match[2] !== path) throw new Error('unexpected commit entry');
  const blob = await exec({file:'git', args:['cat-file', 'blob', match[1]], cwd});
  if (blob?.code !== 0) throw new Error('commit blob unreadable');
  return Buffer.from(blob.stdout);
}

// IO and dispatch-time evidence are supplied by the caller, never rediscovered.
export async function proveStandardsLine(line, context) {
  try {
    const text = line.replace(/\x1b\[[0-9;]*m/g, '').trim();
    const sent = new Map(context.entries.map(entry => [entry.path.toString('utf8'), entry]));
    const base = context.diffCoverageBase;
    if (text === `Diff branch coverage (base ${base ?? 'HEAD'}): no changed tier lines; nothing to attribute.`) {
      let same = 0;
      for (const path of TRUST_CHAIN_TIER_FILES) {
        const blob = await context.readBlob(base ?? context.head, path), entry = sent.get(path);
        if (blob === null && !entry) continue;
        if (blob === null || !entry || sha256(blob) !== entry.sha256) return false;
        same++;
      }
      return same > 0;
    }
    const absent = context.absentRepos;
    if (absent?.length && text === `warn reference-resolution gates: ${absent.join(' / ')} checkout(s) absent — targets in those repos `
      + 'were SKIPPED, not verified (detect-or-skip; a gate that cannot see a target must never report it present).') return true;
    const card = /^(?:warn|error) Backlog item "([A-Za-z0-9-]+)" (.*)$/.exec(text);
    const path = card && `backlog/${card[1]}.md`, entry = card && sent.get(path);
    if (!entry?.tracked) return false;
    if (!INCOMPLETE_SIGNAL.test(card[2])) return true;
    const bytes = await context.readSent(path);
    if (sha256(bytes) !== entry.sha256) return false;
    const body = flat(bytes.toString('utf8'));
    return !INCOMPLETE_SIGNAL.test(card[2].split('"')
      .map((part, index, parts) => index % 2 === 1 && index < parts.length - 1
        && part.length >= 8 && body.includes(flat(part)) ? '' : part).join('"'));
  } catch { return false; }
}
