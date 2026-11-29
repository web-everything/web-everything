import { vi } from 'vitest';
// Inject the strategy's remaining settings reader: the replay never reads the host or checkout settings.
vi.mock('../../../lib/red-team-check-run.mjs', async original => ({ ...await original(),
  readRedTeamGateSource: () => ({ value: { source: 'both' }, sources: { source: 'fixture' } }),
}));
import b from './operator-hold-survives-accept.mjs';
import { defineBreakTest } from '../define-break-test.mjs';
defineBreakTest(b);
