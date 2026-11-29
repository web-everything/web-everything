/** unaudited-tip — fail closed to the adopted head when audit evidence is unavailable. */
import fs from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveOverlayFollowTip } from '../daemon-overlays.mjs';
import { verifyRev } from './shared.mjs';
import { readPlatformPreferences } from '../policy-cascade.mjs';
import { readyEvidence } from '../../operations/prototype-load.mjs';

import { loadRuledWeakened } from '../../operations/prototype-load-io.mjs';

// Resolve as a filesystem path: Vite transforms a literal new URL(..., import.meta.url) into an asset URL.
const TOOL_SETTINGS = join(dirname(fileURLToPath(import.meta.url)), '../../settings/prototype-load.json');

export function makeAuditedTipGate(env = process.env) {
  if (resolveOverlayFollowTip(env) === 'follow') return null;
  let snapshot;
  return (ref, sha) => {
    // Snapshot lazily, once per gate, so every decision in a plan sees the same evidence.
    if (snapshot === undefined) {
      snapshot = { records: [], ruledWeakened: [] };
      try {
        // Evidence provenance is fixed by trusted settings, never WE_FIX_READY_PATH or test flags.
        // Resolve ~ through the account database as HOME is also environment-controlled.
        const tool = JSON.parse(fs.readFileSync(TOOL_SETTINGS, 'utf8'));
        const path = tool.readyRecordPath;
        const home = userInfo().homedir;
        const expanded = path === '~' ? home : path.replace(/^~\//, `${home}/`);
        for (const line of fs.readFileSync(expanded, 'utf8').split('\n')) {
          try { snapshot.records.push(JSON.parse(line)); } catch { /* Bad JSONL lines supply no evidence. */ }
        }
        // The operator allowlist is the same union prototype-load uses; a WEAKENED record is only ever evidence
        // when an entry binds its exact ref, sha, ruling and disclosed findings.
        const platform = readPlatformPreferences({ env, warn: () => {} });
        snapshot.ruledWeakened = loadRuledWeakened({
          platform: platform.prefs.prototypeLoad?.ruledWeakened, tool: tool.ruledWeakened,
          fs, env: { HOME: homedir(), ...env },
        });
      } catch { /* unaudited-tip: unreadable evidence never authorizes a moving tip. */ }
    }
    // The canonical admission judge decides (latest record for the exact ref+sha wins; a red or unruled-WEAKENED
    // record never authorizes). No fingerprint source is passed, so only a record naming this exact sha counts.
    return typeof ref === 'string' && typeof sha === 'string'
      && readyEvidence(snapshot.records, { branch: ref, sha }, snapshot.ruledWeakened, null) !== null;
  };
}

/** Object-only Path B evidence: refuse custom drivers; never run checkout/renormalization filters. */
export function pathBEvidenceGit(git) {
  const env = { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ATTR_NOSYSTEM: '1',
    GIT_CONFIG_PARAMETERS: '', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'merge.renormalize', GIT_CONFIG_VALUE_0: 'false' };
  return (args) => {
    // Only status 1 proves no driver is configured. Unknown/unreadable config cannot authorize a merge.
    if (args[0] === 'merge-tree'
      && git(['config', '--get-regexp', '^merge\\..*\\.driver$'], { env })?.status !== 1) {
      return { status: 128, stdout: '' };
    }
    return git(args, { env });
  };
}

/** True when main already has the tip: an ancestor, or a squash-merge that adds nothing (the tree is main's own). */
export function tipInMain(git, mainSha, sha) {
  if (!mainSha || !sha) return false;
  git = pathBEvidenceGit(git);
  if (git(['merge-base', '--is-ancestor', sha, mainSha]).status === 0) return true;
  const m = git(['merge-tree', '--write-tree', '--no-messages', mainSha, sha]);
  const t = String(m.stdout ?? '').split('\n')[0].trim();
  return m.status === 0 && !!t && t === verifyRev(git, `${mainSha}^{tree}`);
}

/**
 * PURE: the refs whose applied tip a build must NOT be adopted with, judged against the audit evidence NOW.
 * `pinnedFrom` is never an exemption: the applied sha is judged on its own evidence. Exemptions mirror the plan:
 * a tip the running head or main already carries or has (`carries`, `inMain`),
 * and a registration with no adopted history (`auditAdopted` lists the refs that have one; unknown list = fail closed).
 * `held` are the tips the live plan reports as held back (`overlay-unaudited-tip` alerts). No gate (follow mode) = nothing to revoke.
 */
export function revokedAppliedTips({
  applied, auditedTip, held = [], carries = () => false, inMain = () => false, prevHead, mainSha, auditAdopted,
}) {
  return (applied ?? [])
    .filter((a) => {
      if (!a?.ref || !a.sha) return false;
      // A live hold on the applied sha itself always wins over any pin.
      if (held.some((x) => x.detail.ref === a.ref && x.detail.newTip === a.sha)) return true;
      // pinnedFrom is the rejected tip, not evidence for the applied sha: it never exempts. The applied sha is judged below.
      if (typeof auditedTip !== 'function') return false;
      if (carries(a.sha, prevHead) || carries(a.sha, mainSha) || inMain(a.sha)) return false;
      if (Array.isArray(auditAdopted) && !auditAdopted.includes(a.ref)) return false; // never adopted: the plan applies it unaudited
      return auditedTip(a.ref, a.sha) !== true;
    })
    .map((a) => a.ref);
}
