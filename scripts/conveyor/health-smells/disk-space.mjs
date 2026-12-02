/** Writable data-volume space and rate, as independent observation-only episodes. */
import { cascadePolicy, formatCascadeSourcesLine } from '../../lib/policy-cascade.mjs';
const one = n => (Math.round(n * 10) / 10).toFixed(1);
const threshold = (value, fallback, floor = 1) => typeof value === 'number' && Number.isFinite(value) && value >= floor ? value : fallback;

function headline(prefix, consumers) {
  if (consumers.status === 'unknown') return `${prefix}; consumers unknown (scan ${consumers.reason === 'timeout' ? 'timed out' : 'failed'})`;
  if (consumers.status === 'skipped') return `${prefix}; consumers unknown (tick budget)`;
  const partial = consumers.status === 'partial' ? ` (partial ${consumers.k} of ${consumers.n})` : '';
  if (!consumers.top.length) return `${prefix}; no consumers found${partial}`;
  const first = consumers.top[0], start = `${prefix}; top `, end = ` ${one(first.gib)} GiB${partial}`;
  const room = 100 - start.length - end.length;
  const anchor = `/${first.path.split('/').filter(Boolean).slice(0, 2).join('/')}/…`;
  const tail = Math.max(0, room - anchor.length);
  const path = first.path.length > room ? anchor.slice(0, room) + (tail ? first.path.slice(-tail) : '') : first.path;
  return `${start}${path}${end}`;
}

function detail(consumers) {
  if (consumers.status === 'unknown') return `Top consumers unknown (scan ${consumers.reason === 'timeout' ? 'timed out' : 'failed'}).`;
  if (consumers.status === 'skipped') return 'Top consumers unknown (scan skipped: tick budget).';
  const label = consumers.status === 'partial' ? `Top (partial: ${consumers.k} of ${consumers.n} roots scanned)` : 'Top';
  return `${label}: ${consumers.top.length ? consumers.top.map(row => `${row.path} ${one(row.gib)} GiB`).join(', ') : 'none found'}.`;
}

export default {
  id: 'disk-space', scope: 'host', cadence: 'every-tick', probes: ['diskSpace'],
  openAfter: 1, closeAfter: 1, severity: 'high', action: 'alert',
  configure(tool, { env = process.env, platform, log = console.error } = {}) {
    const standard = { diskFreeMinGb: 30, diskFallGbPerHour: 12, diskFallMinGb: 4, diskFallWatchBelowGb: 100 };
    const pick = block => Object.fromEntries(Object.keys(standard).filter(key => block?.[key] !== undefined).map(key => [key, block[key]]));
    const resolved = cascadePolicy('health', pick(tool), { standard, env, platform,
      valid: Object.fromEntries(Object.keys(standard).map(key => [key, value =>
        typeof value === 'number' && Number.isFinite(value) && value >= (key === 'diskFreeMinGb' ? 10 : 1)])), log: () => {} });
    // This contract explicitly defaults invalid supplied values rather than inheriting them.
    for (const key of Object.keys(standard)) if (resolved.invalid.some(entry => entry.startsWith(`tool.${key}=`))) {
      resolved.value[key] = standard[key]; resolved.sources[key] = 'standard'; resolved.leafValues[key] = standard[key];
    }
    log(formatCascadeSourcesLine('health', resolved));
    return resolved;
  },
  summarize({ subject, measure: m }, consumers) {
    let prefix, explanation;
    if (subject === 'data-volume-fall') {
      prefix = `Disk falling ${one(m.fallGbPerHour)} GiB/h to ${one(m.freeGb)} GiB free`;
      explanation = `Disk falling ${one(m.fallGbPerHour)} GiB/h (${one(m.freeGb + m.fallGb)} -> ${one(m.freeGb)} GiB in ${one(m.windowMin)} min).`;
    } else if (subject === 'data-volume-critical') {
      prefix = `CRITICAL: ${one(m.freeGb)} GiB free (critical <10)`;
      explanation = `Disk free ${one(m.freeGb)} GiB (critical <10).`;
    } else {
      prefix = `Warning: ${one(m.freeGb)} GiB free (warn ${m.minGb})`;
      explanation = `Disk free ${one(m.freeGb)} GiB (warn ${m.minGb}, critical <10).`;
    }
    return `${consumers ? headline(prefix, consumers) : prefix + '.'}\n${explanation}${consumers ? ' ' + detail(consumers) : ''}`;
  },
  evaluate({ diskSpace }, { config = {} } = {}) {
    const min = threshold(config.health?.diskFreeMinGb, 30, 10);
    const free = diskSpace.freeGb;
    if (!Number.isFinite(free) || free < 0) return [];
    const critical = free < 10;
    const common = {
      recommendation: 'Free disk space and inspect temporary checkout and cache growth.',
      escalation: { humanOnly: true, status: 'needs-you', reason: 'Data volume disk space is low' },
    };
    const results = [{ ...common, subject: 'data-volume', breach: free < min, measure: { freeGb: free, minGb: min, critical },
      summary: `${critical ? 'CRITICAL' : 'Warning'}: data volume has ${free.toFixed(1)} GiB free (warning below ${min}, critical below 10).`,
    }, { ...common, subject: 'data-volume-critical', breach: critical, measure: { freeGb: free },
      summary: `CRITICAL: ${free.toFixed(1)} GiB free (critical <10).` }];
    const f = diskSpace.fall;
    if (f?.valid && Number.isFinite(f.fallGbPerHour) && Number.isFinite(f.fallGb)) {
      const diskFallGbPerHour = threshold(config.health?.diskFallGbPerHour, 12);
      const diskFallMinGb = threshold(config.health?.diskFallMinGb, 4);
      const diskFallWatchBelowGb = threshold(config.health?.diskFallWatchBelowGb, 100);
      const r = { ...common, subject: 'data-volume-fall',
        breach: f.fallGbPerHour >= diskFallGbPerHour && f.fallGb >= diskFallMinGb && free < diskFallWatchBelowGb,
        measure: { fallGbPerHour: f.fallGbPerHour, windowMin: f.windowMin, fallGb: f.fallGb, freeGb: free,
          diskFallGbPerHour, diskFallMinGb, diskFallWatchBelowGb } };
      r.summary = this.summarize(r);
      results.push(r);
    }
    return results;
  },
};
