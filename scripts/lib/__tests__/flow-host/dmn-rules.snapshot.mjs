// Cross-field rules for flow/daemon-profile v0.1 (daemons.flowBasedDesign, 2026-11-22 16:33 ET).
// Pure functions over records: profile, flow definition, ticks, leases, store writes, daemon policy chain, parity rows,
// promotion. The policy supplies every value; where a needed setting is absent the rule derives the closed outcome
// (FLOW-DMN-022). Loaded by core/tools-v0.1/validate.mjs. Each rule returns [] (ok) or a list of problems.
import crypto from 'node:crypto';

export const EVIDENCE_T = 'https://everstandards.dev/core/evidence/v0.1';
export const OBSERVATION_T = 'https://everstandards.dev/core/observation/v0.1';
const LEVELS = ['company', 'org', 'team', 'repo'];
const TIER = { asserted: 0, replayed: 1, probe: 2 };
const EFFECTFUL = ['claim', 'act', 'report'];
// RFC 8785 (JCS) for the values these records hold (strings, integers, booleans, null, arrays, objects): sorted keys,
// no whitespace, JSON string escaping. Records carry no floats, so JCS number formatting reduces to integer printing.
export const canonical = (x) => Array.isArray(x) ? `[${x.map(canonical).join(',')}]`
  : x && typeof x === 'object' ? `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${canonical(x[k])}`).join(',')}}` : JSON.stringify(x);
export const digestOf = (x) => ({ sha256: crypto.createHash('sha256').update(canonical(x)).digest('hex') });
const same = (a, b) => canonical(a ?? null) === canonical(b ?? null);
export const dur = (d) => { const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(d ?? ''); return m ? (((+m[1] || 0) * 24 + (+m[2] || 0)) * 60 + (+m[3] || 0)) * 60e3 + (+m[4] || 0) * 1e3 : NaN; };
const t = (s) => Date.parse(s);
const stepSet = (a) => (a == null ? null : canonical([...a].sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0))));

// ---- flow states (flat or compound) ----
function statesOf(flow) {
  const out = [];
  (function walk(states) { for (const [name, s] of Object.entries(states ?? {})) { out.push({ name, ...s }); if (s.states) walk(s.states); } })(flow.states);
  return out;
}

// ---- lease arithmetic (FLOW-DMN-010) ----
export function leaseWindows(lease) {
  const d = dur(lease.leaseDuration), w = [{ start: t(lease.acquireTime), end: t(lease.acquireTime) + d }];
  for (const r of lease.renewals ?? []) w.push({ start: t(r.at), end: t(r.at) + d, by: r.by, prevEnd: w.at(-1).end, prevStart: w.at(-1).start });
  return w;
}

// ---- daemon policy cascade (FLOW-DMN-021; D15: tighten freely, loosening needs a cited approval) ----
function loosenings(parent, child) {
  const out = [];
  for (const [name, c] of Object.entries(child.daemons ?? {})) {
    const p = parent?.daemons?.[name] ?? {};
    if (c.mode === 'enforce' && p.mode !== 'enforce') out.push(`/daemons/${name}/mode`);
    if (c.parity && p.parity) {
      if (c.parity.minRows < p.parity.minRows) out.push(`/daemons/${name}/parity/minRows`);
      if (dur(c.parity.window) > dur(p.parity.window)) out.push(`/daemons/${name}/parity/window`);
      if (c.parity.maxDisagree > p.parity.maxDisagree) out.push(`/daemons/${name}/parity/maxDisagree`);
      if (TIER[c.parity.minTier] < TIER[p.parity.minTier]) out.push(`/daemons/${name}/parity/minTier`);
    }
  }
  return out;
}
export function effectivePolicy(chain) {
  const eff = { daemons: {} };
  for (const p of chain) for (const [name, s] of Object.entries(p.daemons ?? {})) eff.daemons[name] = { ...(eff.daemons[name] ?? {}), ...s };
  return eff;
}
function chainProblems(chain) {
  const out = [];
  chain.forEach((p, i) => {
    if (i === 0) { if (p.level !== 'company') out.push('cascade must start at company (FLOW-DMN-021)'); return; }
    const parent = chain[i - 1];
    if (LEVELS.indexOf(p.level) <= LEVELS.indexOf(parent.level)) out.push(`level ${p.level} does not sit below ${parent.level} (FLOW-DMN-021)`);
    if (p.parent?.uri !== parent.id || !same(p.parent?.digest, digestOf(parent))) out.push(`${p.id} does not pin its parent by URI and digest (FLOW-DMN-021)`);
    for (const path of loosenings(effectivePolicy(chain.slice(0, i)), p)) if (!(p.loosens ?? []).some((l) => l.path === path)) out.push(`${p.level} loosens ${path} without a cited approval (FLOW-DMN-021)`);
  });
  return out;
}

export function makeRules() {
  return {
    // FLOW-DMN-001: same flow digest and projection@seq give the same Step[] (plan() pure and deterministic)
    planDeterministic: (ticks) => {
      const seen = new Map(), out = [];
      for (const k of ticks) {
        if (k.plan == null) continue;
        const key = canonical([k.flow.digest, k.projection.digest, k.projection.seq]);
        if (seen.has(key) && seen.get(key) !== stepSet(k.plan)) out.push(`ticks ${k.id} and an earlier tick planned differently for the same flow digest and projection@seq (FLOW-DMN-001)`);
        seen.set(key, stepSet(k.plan));
      }
      return out;
    },
    // FLOW-DMN-005: every non-final state bound exactly once; step type fits the state kind
    bindingsCoverFlow: ({ profile, flow }) => {
      const out = [], states = statesOf(flow);
      const fit = { poll: ['compute'], wait: ['compute', 'confirm'], claim: ['effect'], act: ['effect', 'judge'], report: ['effect'] };
      for (const s of states.filter((x) => x.kind !== 'final' && !x.states)) {
        const b = profile.bindings.filter((x) => x.state === s.name);
        if (b.length !== 1) { out.push(`state ${s.name} bound ${b.length} times (FLOW-DMN-005)`); continue; }
        if (!fit[b[0].type].includes(s.kind)) out.push(`state ${s.name} (${s.kind}) bound as ${b[0].type} (FLOW-DMN-005)`);
        if (b[0].type === 'wait' && !s.timeout) out.push(`wait state ${s.name} has no timer (FLOW-DMN-005)`);
      }
      for (const b of profile.bindings) if (!states.some((s) => s.name === b.state)) out.push(`binding for unknown state ${b.state} (FLOW-DMN-005)`);
      return out;
    },
    // FLOW-DMN-008: time arrives as projection input
    clockAsInput: (tick) => (tick.projection.now === tick.tickAt ? [] : [`projection.now ${tick.projection.now} is not the tick time ${tick.tickAt} (FLOW-DMN-008)`]),
    // FLOW-DMN-010: expiry is the last renewal (or acquire) plus the duration; renewals by the holder, before expiry
    leaseWindow: (lease) => {
      const out = [], w = leaseWindows(lease);
      if (t(lease.expiresAt) !== w.at(-1).end) out.push(`expiresAt ${lease.expiresAt} is not the last window end (FLOW-DMN-010)`);
      for (const x of w.slice(1)) {
        if (x.by !== lease.holderIdentity) out.push(`renewal by ${x.by}, not the holder (FLOW-DMN-010)`);
        if (x.start >= x.prevEnd) out.push('renewal at or after expiry: the lease was lost (FLOW-DMN-010)');
        if (x.start < x.prevStart) out.push('renewal before the window it renews (FLOW-DMN-010)');
      }
      return out;
    },
    // FLOW-DMN-011: renew by the half-window point
    renewByHalf: (lease) => leaseWindows(lease).slice(1).filter((x) => x.start > x.prevStart + (x.prevEnd - x.prevStart) / 2).map((x) => `renewal at ${new Date(x.start).toISOString()} is past half the window (FLOW-DMN-011)`),
    // FLOW-DMN-012: fences rise per subject, live leases never overlap, the store refuses a lower fence
    fencing: ({ leases, writes = [] }) => {
      const out = [], bySub = new Map();
      for (const l of leases) bySub.set(l.subject, [...(bySub.get(l.subject) ?? []), l]);
      for (const [sub, ls] of bySub) {
        ls.sort((a, b) => t(a.acquireTime) - t(b.acquireTime));
        for (let i = 1; i < ls.length; i++) {
          if (ls[i].fence <= ls[i - 1].fence) out.push(`${sub}: fence ${ls[i].fence} does not rise above ${ls[i - 1].fence} (FLOW-DMN-012)`);
          const prevEnd = Math.min(t(ls[i - 1].expiresAt), ls[i - 1].release ? t(ls[i - 1].release.at) : Infinity);
          if (t(ls[i].acquireTime) < prevEnd) out.push(`${sub}: lease ${ls[i].id} acquired while ${ls[i - 1].id} was live (FLOW-DMN-012)`);
        }
      }
      for (const w of writes) {
        const max = Math.max(0, ...(bySub.get(w.subject) ?? []).filter((l) => t(l.acquireTime) <= t(w.at)).map((l) => l.fence));
        if (w.fence < max && w.accepted) out.push(`store accepted a write with fence ${w.fence} below ${max} (FLOW-DMN-012)`);
        if (w.fence >= max && max > 0 && !w.accepted && w.reason === 'stale-fence') out.push(`store refused a current fence ${w.fence} as stale (FLOW-DMN-012)`);
      }
      return out;
    },
    // FLOW-DMN-013: every act and report runs under a lease this host holds, with the lease's fence, inside its window
    actUnderLease: ({ tick, leases }) => {
      const out = [];
      for (const a of tick.actual.filter((x) => ['act', 'report'].includes(x.type) && x.effects.length)) {
        const l = leases.find((y) => y.id === a.lease?.id);
        if (!l) { out.push(`${a.step.key}: ${a.type} without a lease (FLOW-DMN-013)`); continue; }
        if (l.holderIdentity !== tick.host) out.push(`${a.step.key}: lease held by ${l.holderIdentity}, not ${tick.host} (FLOW-DMN-013)`);
        if (a.lease.fence !== l.fence) out.push(`${a.step.key}: fence ${a.lease.fence} is not the lease's ${l.fence} (FLOW-DMN-013)`);
        if (t(a.startedAt) >= t(l.expiresAt) || t(a.startedAt) < t(l.acquireTime)) out.push(`${a.step.key}: started outside the lease window (FLOW-DMN-013)`);
      }
      return out;
    },
    // FLOW-DMN-014: unknown lease state fails closed
    leaseUnknownClosed: (tick) => {
      const unknown = tick.actual.some((a) => (a.type === 'claim' && (a.step.outcome === 'unknown' || a.lease?.state === 'unknown')) || a.lease?.state === 'unknown');
      if (!unknown) return [];
      const out = [];
      if (tick.actual.some((a) => ['act', 'report'].includes(a.type) && a.effects.length)) out.push('lease state unknown, yet the host acted (FLOW-DMN-014)');
      if (tick.refused?.reason !== 'lease-unknown') out.push('lease state unknown without refused.reason lease-unknown (FLOW-DMN-014)');
      return out;
    },
    // FLOW-DMN-015: an act whose lease expires mid-act ends unknown/stale and does no effect after expiry
    expiryMidAct: ({ tick, leases }) => {
      const out = [];
      for (const a of tick.actual.filter((x) => x.type === 'act' && x.lease)) {
        const l = leases.find((y) => y.id === a.lease.id); if (!l) continue;
        const exp = t(l.expiresAt);
        for (const e of a.effects) if (t(e.at) >= exp) out.push(`${a.step.key}: effect ${e.name} after the lease expired (FLOW-DMN-015)`);
        if ((!a.endedAt || t(a.endedAt) > exp) && !(a.step.outcome === 'unknown' && a.reason === 'stale' && a.step.route !== 'advance')) out.push(`${a.step.key}: lease expired mid-act, outcome must be unknown/stale and not advance (FLOW-DMN-015)`);
      }
      return out;
    },
    // FLOW-DMN-016: release by the holder with its fence, or by a reaper only after expiry
    releaseRules: (lease) => {
      const r = lease.release; if (!r) return [];
      const out = [];
      if (r.fence !== lease.fence) out.push(`release fence ${r.fence} is not the lease fence ${lease.fence} (FLOW-DMN-016)`);
      if (r.reason === 'reaped') { if (t(r.at) < t(lease.expiresAt)) out.push('reaper released a live lease (FLOW-DMN-016)'); }
      else if (r.by !== lease.holderIdentity) out.push(`release by ${r.by}, not the holder (FLOW-DMN-016)`);
      return out;
    },
    // FLOW-DMN-019: shadow never performs a planned effect
    shadowNoPlanEffects: (tick) => {
      if (tick.mode !== 'shadow') return [];
      return tick.actual.filter((a) => a.source === 'plan' && a.effects.length).map((a) => `${a.step.key}: shadow tick performed a planned effect (FLOW-DMN-019)`);
    },
    // FLOW-DMN-021: cascade order, parent pins, loosening approvals
    policyCascade: (chain) => chainProblems(chain),
    // FLOW-DMN-022: no defaults; closed outcomes where a setting is absent
    closedDefaults: ({ tick, chain, leases = [] }) => {
      const out = [...chainProblems(chain)], s = effectivePolicy(chain).daemons[tick.daemon] ?? {};
      if (tick.mode === 'enforce' && s.mode !== 'enforce') out.push(`tick runs enforce but the effective mode is ${s.mode ?? 'absent (closed: shadow)'} (FLOW-DMN-022)`);
      const claimed = tick.actual.filter((a) => a.type === 'claim' && a.lease && a.lease.state !== 'unknown');
      for (const a of claimed) {
        const l = leases.find((y) => y.id === a.lease.id);
        if (!s.lease?.duration) out.push(`${a.step.key}: claim took a lease with no lease duration in the policy (closed: refuse) (FLOW-DMN-022)`);
        else if (l && dur(l.leaseDuration) !== dur(s.lease.duration)) out.push(`${a.step.key}: lease duration ${l.leaseDuration} is not the policy's ${s.lease.duration} (FLOW-DMN-022)`);
      }
      return out;
    },
    // FLOW-DMN-024: refuse on stale code, flow or profile; never on drift outside the action's code
    staleRefuses: ({ tick, profile }) => {
      const out = [], why = [];
      if (!same(tick.code.running, tick.code.declared)) why.push('stale-code');
      if (!same(tick.flow.digest, profile.flow.digest) || tick.flow.uri !== profile.flow.uri) why.push('stale-flow');
      if (!same(tick.profile.digest, digestOf(profile))) why.push('stale-profile');
      const acted = tick.actual.some((a) => EFFECTFUL.includes(a.type) && a.effects.length);
      if (why.length) {
        if (acted) out.push(`host acted while ${why.join(', ')} (FLOW-DMN-024)`);
        if (!why.includes(tick.refused?.reason)) out.push(`refused.reason must name ${why.join(' or ')} (FLOW-DMN-024)`);
      } else if (['stale-code', 'stale-flow', 'stale-profile'].includes(tick.refused?.reason)) out.push(`refused as ${tick.refused.reason} though the digests match${tick.code.outsideDrift ? ' (drift outside the action code does not refuse)' : ''} (FLOW-DMN-024)`);
      return out;
    },
    // FLOW-DMN-025: strict (gate, trust-chain) code is digested as the whole tree
    strictScope: ({ tick, profile }) => (profile.bindings.some((b) => b.strict) && tick.code.scope !== 'tree' ? ['a strict binding needs code.scope tree (FLOW-DMN-025)'] : []),
    // FLOW-DMN-026: reloads only between ticks, never with an act in flight
    reloadBetweenTicks: (ticks) => {
      const out = [];
      for (let i = 1; i < ticks.length; i++) {
        const a = ticks[i - 1], b = ticks[i];
        if (b.seq !== a.seq + 1) out.push(`tick seq ${b.seq} does not follow ${a.seq} (FLOW-DMN-026)`);
        const changed = !same(a.code.running, b.code.running) || !same(a.flow.digest, b.flow.digest) || !same(a.profile.digest, b.profile.digest) || a.mode !== b.mode;
        if (changed && a.inFlight.length) out.push(`reload after tick ${a.seq} with ${a.inFlight.length} act(s) in flight (FLOW-DMN-026)`);
      }
      return out;
    },
    // FLOW-DMN-027: a set-aside overlay raises an alert
    overlayAlert: (tick) => (tick.code.overlay?.status === 'set-aside' && !tick.code.overlay.alert ? ['overlay set aside without an alert (FLOW-DMN-027)'] : []),
    // FLOW-DMN-028: enforce performs only planned steps, and unknown never advances
    enforceFollowsPlan: (tick) => {
      const out = [];
      for (const p of tick.plan ?? []) if (p.outcome === 'unknown' && p.route === 'advance') out.push(`${p.key}: planned unknown routed advance (FLOW-DMN-028)`);
      if (tick.mode !== 'enforce') return out;
      for (const a of tick.actual) {
        if (a.source !== 'plan') out.push(`${a.step.key}: enforce tick ran a ${a.source} step (FLOW-DMN-028)`);
        else if (!(tick.plan ?? []).some((p) => same(p, a.step))) out.push(`${a.step.key}: not a step plan() returned (FLOW-DMN-028)`);
      }
      return out;
    },
    // FLOW-DMN-031: agree is RFC 8785 byte equality of planned and actual step sets; the row binds its tick
    parityAgree: ({ row, tick }) => {
      const n = row.predicate.native, out = [];
      const want = n.plan == null || n.actual == null ? 'unknown' : stepSet(n.plan) === stepSet(n.actual) ? 'agree' : 'disagree';
      if (n.agree !== want) out.push(`agree is ${n.agree}, canonical comparison gives ${want} (FLOW-DMN-031)`);
      if (tick) {
        if (n.tick !== tick.id) out.push('row names another tick (FLOW-DMN-031)');
        if (!same(n.projection, { digest: tick.projection.digest, seq: tick.projection.seq })) out.push('row projection@seq is not the tick\'s (FLOW-DMN-031)');
        if (!same(n.flowDigest, tick.flow.digest) || !same(n.codeDigest, tick.code.running)) out.push('row flow or code digest is not the tick\'s (FLOW-DMN-031)');
        if (!same(n.plan, tick.plan)) out.push('row plan is not the tick\'s plan (FLOW-DMN-031)');
      }
      return out;
    },
    // FLOW-DMN-032: a disagreement names its finding
    disagreeFinding: (row) => (row.predicate.native.agree === 'disagree' && !row.predicate.native.finding ? ['disagreement row names no finding (FLOW-DMN-032)'] : []),
    // FLOW-DMN-034 / FLOW-DMN-035: promotion needs enough counted parity evidence; observations never count
    promotionEvidence: ({ promotion: p, chain, rows }) => {
      const out = [...chainProblems(chain)];
      if (p.policy.uri !== chain.at(-1)?.id || !same(p.policy.digest, digestOf(chain.at(-1)))) out.push('promotion does not pin the effective policy (FLOW-DMN-034)');
      const par = effectivePolicy(chain).daemons[p.daemon]?.parity;
      if (!par) return [...out, 'no parity settings in the effective policy: promotion refused (closed) (FLOW-DMN-034)'];
      if (!same(p.approval.subjectVersion.flow, p.flow.digest) || !same(p.approval.subjectVersion.code, p.codeDigest)) out.push('approval does not name the exact flow and code version (FLOW-DMN-034)');
      const cited = rows.filter((r) => p.parity.some((c) => same(c.digest, digestOf(r))));
      if (cited.length !== p.parity.length) out.push('a cited parity row is missing or its digest does not match (FLOW-DMN-034)');
      const lo = t(p.at) - dur(par.window), hi = t(p.at);
      const inScope = (r) => r.predicateType === EVIDENCE_T && r.predicate?.kind === 'x-flow-daemon-parity' && r.predicate.native?.daemon === p.daemon
        && same(r.predicate.native.flowDigest, p.flow.digest) && same(r.predicate.native.codeDigest, p.codeDigest)
        && t(r.predicate.producedAt) >= lo && t(r.predicate.producedAt) <= hi;
      const counted = cited.filter((r) => inScope(r) && TIER[r.predicate.provenanceTier] >= TIER[par.minTier] && r.predicate.native.agree === 'agree');
      const bad = rows.filter((r) => inScope(r) && r.predicate.native.agree !== 'agree');
      if (counted.length < par.minRows) out.push(`${counted.length} counted agreeing rows, policy needs ${par.minRows} (FLOW-DMN-034/035)`);
      if (bad.length > par.maxDisagree) out.push(`${bad.length} disagreeing or unknown rows in the window, policy allows ${par.maxDisagree} (FLOW-DMN-034)`);
      if (cited.some((r) => r.predicateType === OBSERVATION_T) && counted.length < par.minRows) out.push('observations cited as parity evidence never count (FLOW-DMN-035)');
      return out;
    },
  };
}
