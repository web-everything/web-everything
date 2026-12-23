/** Writable data-volume space: surface exhaustion, a disk floor that holds new starts, or a floor that is off, to the operator. */
const FLOOR_OFF = {
  subject: 'disk-floor',
  recommendation: 'Set {"diskFloor":{"enabled":true}} in this host\'s own platform preferences file; the next pass reads it.',
  escalation: { humanOnly: true, status: 'needs-you', reason: 'The disk floor is off on this host' },
};
export default {
  id: 'disk-space', scope: 'host', cadence: 'every-tick', probes: ['diskSpace'],
  openAfter: 1, closeAfter: 1, severity: 'high', action: 'alert',
  evaluate({ diskSpace }, { config = {} } = {}) {
    const configured = config.health?.diskFreeMinGb;
    const min = typeof configured === 'number' && Number.isFinite(configured) && configured >= 10 ? configured : 30;
    const free = diskSpace.freeGb;
    const floor = diskSpace.floor;
    const known = Number.isFinite(free) && free >= 0;
    // A host that runs this watch runs the daemons too, so a floor that is off there must be seen, whatever turned it off.
    const off = floor ? [{ ...FLOOR_OFF, breach: floor.off === true, measure: { floorOn: !floor.off },
      summary: floor.off ? `Warning: the disk floor is OFF on this host (${floor.why}); a nearly full disk would not stop new starts.` : 'The disk floor is on.' }] : [];
    // The floor (we:scripts/lib/disk-floor.mjs) stops new starts well above the warning level: never let that be silent.
    if (!known && !floor?.held) return off;
    const critical = known && free < 10;
    return [{ subject: 'data-volume', breach: (known && free < min) || floor?.held === true, measure: { freeGb: known ? free : null, minGb: min, critical, ...(floor ? { floorHeld: floor.held, floorUnreadable: floor.unreadable } : {}) },
      summary: [known ? `${critical ? 'CRITICAL' : 'Warning'}: data volume has ${free.toFixed(1)} GiB free (warning below ${min}, critical below 10).` : 'Warning: data volume free space is unreadable.',
        ...(floor?.held ? [`No new review, fix, verify run or build starts: ${floor.why}.`] : [])].join(' '),
      recommendation: 'Free disk space and inspect temporary checkout and cache growth.',
      escalation: { humanOnly: true, status: 'needs-you', reason: floor?.held ? 'The disk floor holds new starts' : 'Data volume disk space is low' },
    }, ...off];
  },
};
