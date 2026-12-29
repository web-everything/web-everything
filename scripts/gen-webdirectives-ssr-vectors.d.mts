import type { SsrWireVectorSuite, typeForms } from '../conformance-vectors/webdirectives-ssr.vectors.js';

export function projectVectors(): Promise<SsrWireVectorSuite>;
export function requireTypeForms(given: { webdirectivesSsrSuite: SsrWireVectorSuite; typeForms: typeof typeForms }): void;
export function serialize(suite: SsrWireVectorSuite): string;
