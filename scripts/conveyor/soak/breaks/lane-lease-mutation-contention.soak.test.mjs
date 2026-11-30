// @vitest-environment node
import b from './lane-lease-mutation-contention.mjs';
import { defineBreakTest } from '../define-break-test.mjs';

// Registered automatically by breaks/index.mjs's disk discovery.
// Includes real auto-pick claims with temporary and persistent post-action reaper contention.
defineBreakTest(b);
