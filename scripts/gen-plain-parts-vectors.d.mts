import type { ConformanceVectorSuite } from '../conformance-vectors/schema.js';

export function projectSuites(): Promise<ConformanceVectorSuite[]>;
export function serialize(suites: readonly ConformanceVectorSuite[]): string;
