// @vitest-environment node
import b from './lane-removal-release-failure.mjs';
import { defineBreakTest } from '../define-break-test.mjs';

// Discovered automatically by breaks/index.mjs; both real removal commands exercise a post-rename release fault.
defineBreakTest(b);
