/**
 * A case with no `type` form, named in `NOT_IN_TYPE_FORM`, must load and pass. This puts a comment directive into each
 * `is` list and then runs every test of `webdirectives-ssr.vectors.test.ts` over those lists.
 */
import { NOT_IN_TYPE_FORM, webdirectivesSsrSuite } from '../webdirectives-ssr.vectors.js';

const add = <T extends { id: string; input: string }>(list: ReadonlyArray<T>, id: string, input: string): void => {
  const like = list.find((c) => c.input.startsWith('<template is="if"'))!;
  (list as T[]).push({ ...like, id, input });
  (NOT_IN_TYPE_FORM as Record<string, string>)[id] = 'a comment directive';
};
const comment = (value: string) => `<!-- control:if condition="show" -->${value}<!-- /control:if -->`;
add(webdirectivesSsrSuite.vectors, 'webdirectives-ssr/if/listed-comment', comment('<p>{{a}}</p>'));
add(webdirectivesSsrSuite.refusals!, 'webdirectives-ssr/refused/listed-comment', comment('<script>{{x}}</script>'));

await import('./webdirectives-ssr.vectors.test.js');
