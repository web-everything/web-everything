/**
 * Conformance-vector suite `one-value` (Web Expressions): the parse list holds every expression, and a place
 * that needs one value refuses more than one.
 *
 * The cases are data in `one-value.vectors.json`, so any language can read them. How to grade:
 * `one-value-harness-contract.md`.
 */
import data from './one-value.vectors.json';
import { assertConformanceSuite, type ConformanceVectorSuite } from './schema.js';

export const oneValueSuite: ConformanceVectorSuite = assertConformanceSuite(data as unknown as ConformanceVectorSuite);
