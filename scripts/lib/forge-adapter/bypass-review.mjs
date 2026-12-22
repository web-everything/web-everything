/** Pure bypass manifest validation and observation records (forge-adapter v0.1.2). */
import { createHash } from 'node:crypto';
const BASE = 'https://everstandards.dev/ship';
const OURS = `${BASE}/fixtures/ours`;
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const canonical = value => JSON.stringify(value, (_, v) => v && !Array.isArray(v) && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);
const requireValue = (ok, reason) => { if (!ok) throw new Error(reason); };
const positive = n => Number.isSafeInteger(n) && n > 0;
const component = value => typeof value === 'string' && /^[A-Za-z0-9_.-]+$/.test(value);
const sources = ['Repository', 'Organization'];
export function actorIdentity(actor, owner) {
  const types = { RepositoryRole: 'repository-role', Team: 'team', Integration: 'integration', OrganizationAdmin: 'organization-admin', DeployKey: 'deploy-key' };
  requireValue(actor && Object.hasOwn(types, actor.actor_type), 'actor-type');
  requireValue(['always', 'pull_request', 'exempt'].includes(actor.bypass_mode), 'bypass-mode');
  const numeric = ['RepositoryRole', 'Team', 'Integration'].includes(actor.actor_type);
  requireValue(!numeric || positive(actor.actor_id), 'actor-id');
  return `${OURS}/forge/${owner}/${types[actor.actor_type]}${numeric ? `/${actor.actor_id}` : ''}`;
}
export function validateActors(actors, owner) {
  requireValue(Array.isArray(actors), 'bypass-actors');
  const identities = actors.map(a => actorIdentity(a, owner));
  requireValue(new Set(identities).size === identities.length, 'duplicate-actor');
}
export function validateManifest(m) {
  requireValue(m && ['owner', 'repo', 'branch'].every(k => component(m[k])), 'manifest-target');
  requireValue(Array.isArray(m.rulings) && m.rulings.length > 0 && m.rulings.every(r => typeof r === 'string' && r.trim())
    && new Set(m.rulings).size === m.rulings.length, 'manifest-rulings');
  requireValue(Array.isArray(m.rulesets) && m.rulesets.length > 0 && m.rulesets.length <= 50, 'manifest-id-limit');
  const ids = new Set();
  for (const r of m.rulesets) {
    requireValue(r && positive(r.id) && !ids.has(r.id), 'manifest-id'); ids.add(r.id);
    requireValue(typeof r.name === 'string' && r.name.trim() && sources.includes(r.source_type), 'manifest-source');
    requireValue(typeof r.ruling === 'string' && r.ruling.trim() && m.rulings.includes(r.ruling), 'manifest-ruling');
    validateActors(r.bypass_actors, m.owner);
  }
  return m;
}
export function reviewBypass({ manifest: m, manifestBytes, live, at }) {
  validateManifest(m);
  requireValue(typeof at === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(at) && Number.isFinite(Date.parse(at)), 'observation-time');
  const pin = { uri: `${OURS}/we/scripts/rulesets/main-bypass-set.json`, digest: { sha256: sha256(manifestBytes) } };
  const entries = [...m.rulesets].sort((a, b) => a.id - b.id), findings = [], observed = [];
  const discovery = live?.discovery?.state === 'read' ? { state: 'read' }
    : { state: 'unreadable', reason: live?.discovery?.reason ?? 'missing-discovery' };
  const committedRulesets = entries.map(r => ({ rulesetType: `${BASE}/forge-adapter/committed-ruleset/v0.1`,
    id: `${OURS}/rulesets/${m.owner}-${m.branch}/${r.id}`, target: `refs/heads/${m.branch}`, source: pin,
    bypassActors: r.bypass_actors.map(a => ({ actor: actorIdentity(a, m.owner), ruling: { key: r.ruling } })).sort((a, b) => a.actor.localeCompare(b.actor)) }));
  const reads = live?.rulesets ?? [], effective = live?.discovery?.ids ?? [];
  for (const id of effective) if (!entries.some(r => r.id === id)) findings.push({ ruleset: id, kind: 'ruleset-uncommitted' });
  for (const read of reads) {
    if (Object.hasOwn(read, 'current_user_can_bypass')) observed.push({ ruleset: read.id, currentUserCanBypass: read.current_user_can_bypass });
    if (read.state !== 'read' && !entries.some(r => r.id === read.id)) findings.push({ ruleset: read.id, kind: 'unreadable', reason: read.reason ?? 'missing-read' });
  }
  const reviews = entries.map((r, i) => {
    const read = reads.find(x => x.id === r.id), c = committedRulesets[i];
    const state = read?.state === 'read' ? 'read' : 'unreadable';
    const observation = { state, observedAt: read?.observedAt ?? at, ...(read?.observation ? { observation: read.observation } : {}) };
    const core = [];
    if (state === 'unreadable') findings.push({ ruleset: r.id, kind: 'unreadable', reason: read?.reason ?? 'missing-read' });
    else {
      const actors = read.bypass_actors.map(a => actorIdentity(a, m.owner)).sort(); observation.actors = actors;
      const committed = c.bypassActors.map(a => a.actor);
      core.push(...actors.filter(a => !committed.includes(a)).map(actor => ({ actor, kind: 'live-only' })),
        ...committed.filter(a => !actors.includes(a)).map(actor => ({ actor, kind: 'committed-only' })));
      findings.push(...core.map(f => ({ ruleset: r.id, ...f })));
      for (const a of r.bypass_actors) {
        const other = read.bypass_actors.find(b => actorIdentity(a, m.owner) === actorIdentity(b, m.owner));
        if (other && other.bypass_mode !== a.bypass_mode) findings.push({ ruleset: r.id, kind: 'scope-diverged', live: other.bypass_mode, committed: a.bypass_mode });
      }
      if (effective.includes(r.id) && live.discovery.sources?.[r.id] !== r.source_type) findings.push({ ruleset: r.id, kind: 'unreadable', reason: 'source-mismatch' });
    }
    if (discovery.state === 'read' && (!effective.includes(r.id) || (state === 'read' && read.enforcement !== 'active')))
      findings.push({ ruleset: r.id, kind: 'ruleset-missing' });
    return { reviewType: `${BASE}/forge-adapter/bypass-review/v0.1`, id: `${OURS}/we/bypass-review/${r.id}?at=${at}`,
      committed: { uri: c.id, digest: { sha256: sha256(canonical(c)) } }, live: observation,
      outcome: state === 'unreadable' ? 'unknown' : core.length ? 'diverged' : 'match', findings: core, at };
  });
  const unknown = discovery.state !== 'read' || findings.some(f => f.kind === 'unreadable');
  return { runType: `${OURS}/we/bypass-review-run/v0.1`, manifest: pin, committedRulesets, reviews,
    extension: { type: `${OURS}/we/bypass-review-extension/v0.1`, findings, discovery, observed },
    outcome: unknown ? 'unknown' : findings.length ? 'diverged' : 'match', at };
}
