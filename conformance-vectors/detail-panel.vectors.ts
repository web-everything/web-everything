/**
 * Behavioral conformance vectors for the detail panel (rules DP-1 to DP-12 on the master-detail block page).
 * Steps, keys and one faulty sample per case: `detail-panel-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/detail-panel';
const page = (width: number, more: Record<string, unknown> = {}) => ({ do: 'render', width, ...more });
const choose = (row: string, using = 'click') => ({ do: 'choose', row, with: using });
const follow = { do: 'follow' };
const back = { do: 'back' };
const close = (using = 'Close') => ({ do: 'close', with: using });
const resize = (width: number) => ({ do: 'resize', width });

export const detailPanelSuite: ConformanceVectorSuite = {
  standard: 'detail-panel',
  contract,
  vectors: [
    {
      id: 'detail-panel/back/sheet-closes-at-the-same-place', contract, description: 'DP-4, DP-8',
      steps: [page(390), choose('14'), back],
      expect: { shown: null, addressRecord: null, listPlace: 'same', focusOn: 'row:14' },
      observeVia: ['shown', 'addressRecord', 'listPlace', 'focusOn'],
    },
    {
      id: 'detail-panel/history/one-back-after-several-rows', contract, description: 'DP-4',
      steps: [page(1400), choose('1'), choose('2'), choose('3'), back],
      expect: { shown: null, currentRow: null, addressRecord: null, onPageBefore: false },
      observeVia: ['shown', 'currentRow', 'addressRecord', 'onPageBefore'],
    },
    {
      id: 'detail-panel/history/back-from-a-link-inside-sheet', contract, description: 'DP-4',
      steps: [page(390), choose('4'), follow, back],
      expect: { shown: '4', addressRecord: '4', form: 'sheet' },
      observeVia: ['shown', 'addressRecord', 'form'],
    },
    {
      id: 'detail-panel/history/back-from-a-link-inside-pane', contract, description: 'DP-4',
      steps: [page(1400), choose('4'), follow, back],
      expect: { shown: '4', addressRecord: '4', form: 'pane' },
      observeVia: ['shown', 'addressRecord', 'form'],
    },
    {
      id: 'detail-panel/history/row-after-a-link-starts-anew', contract, description: 'DP-4',
      steps: [page(1400), choose('4'), follow, choose('9'), back],
      expect: { shown: null, addressRecord: null, onPageBefore: false },
      observeVia: ['shown', 'addressRecord', 'onPageBefore'],
    },
    {
      id: 'detail-panel/opening/sheet-takes-the-focus-to-the-title', contract, description: 'DP-8',
      steps: [page(390), choose('2')],
      expect: { shown: '2', focusOn: 'title' },
      observeVia: ['shown', 'focusOn'],
    },
    {
      id: 'detail-panel/opening/pane-leaves-the-focus-on-the-row', contract, description: 'DP-8',
      steps: [page(1400), choose('2', 'Enter')],
      expect: { shown: '2', focusOn: 'row:2' },
      observeVia: ['shown', 'focusOn'],
    },
    {
      id: 'detail-panel/closing/close-leaves-no-step', contract, description: 'DP-5',
      steps: [page(390), choose('2'), follow, close('Close'), back],
      expect: { onPageBefore: true },
      observeVia: ['onPageBefore'],
    },
    {
      id: 'detail-panel/closing/escape-leaves-no-step', contract, description: 'DP-5',
      steps: [page(390), choose('2'), follow, close('Escape'), back],
      expect: { onPageBefore: true },
      observeVia: ['onPageBefore'],
    },
    {
      id: 'detail-panel/closing/press-beside-leaves-no-step', contract, description: 'DP-5',
      steps: [page(390), choose('2'), follow, close('beside'), back],
      expect: { onPageBefore: true },
      observeVia: ['onPageBefore'],
    },
    {
      id: 'detail-panel/closing/focus-returns-to-the-row-came-from', contract, description: 'DP-8',
      steps: [page(390), choose('2'), follow, close('Close')],
      expect: { shown: null, addressRecord: null, focusOn: 'row:2' },
      observeVia: ['shown', 'addressRecord', 'focusOn'],
    },
    {
      id: 'detail-panel/address/close-from-a-shared-address', contract, description: 'DP-5, DP-8',
      steps: [page(390, { record: '7' }), close('Close')],
      expect: { shown: null, addressRecord: null, onPageBefore: false, stepsAdded: 0, focusOn: 'row:7' },
      observeVia: ['shown', 'addressRecord', 'onPageBefore', 'stepsAdded', 'focusOn'],
    },
    {
      id: 'detail-panel/address/close-after-a-link-shows-the-list', contract, description: 'DP-5',
      steps: [page(390, { record: '7' }), follow, close('Close')],
      expect: { shown: null, addressRecord: null, onPageBefore: false },
      observeVia: ['shown', 'addressRecord', 'onPageBefore'],
    },
    {
      id: 'detail-panel/address/close-after-a-link-from-a-shared-address', contract, description: 'DP-5',
      steps: [page(390, { record: '7' }), follow, close('Close'), back],
      expect: { onPageBefore: true },
      observeVia: ['onPageBefore'],
    },
    {
      id: 'detail-panel/size/widen-keeps-the-record', contract, description: 'DP-2',
      steps: [page(390), choose('6'), resize(1400)],
      expect: { shown: '6', form: 'pane', stepsAdded: 1 },
      observeVia: ['shown', 'form', 'stepsAdded'],
    },
    {
      id: 'detail-panel/size/widen-and-narrow-keeps-the-record', contract, description: 'DP-2',
      steps: [page(390), choose('6'), resize(1400), resize(390)],
      expect: { shown: '6', form: 'sheet', stepsAdded: 1 },
      observeVia: ['shown', 'form', 'stepsAdded'],
    },
    {
      id: 'detail-panel/small/large-text-on-a-narrow-screen', contract, description: 'DP-12',
      steps: [page(320, { textSize: 200 }), choose('1')],
      expect: { closeInSight: true, sideScroll: false, cutOff: false },
      observeVia: ['closeInSight', 'sideScroll', 'cutOff'],
    },
    {
      id: 'detail-panel/text/written-as-text', contract, description: 'DP-9, RV-10',
      steps: [page(390, { record: 'markup' })],
      expect: { text: ['<b>Title</b>', '<s>Trail</s>', '<u>State</u>', '<img src=x>'], noElementFromText: ['b', 's', 'u', 'img'], matchers: { text: 'deep-equal', noElementFromText: 'deep-equal' } },
      observeVia: ['text', 'noElementFromText'],
    },
    {
      id: 'detail-panel/links/refused-scheme', contract, description: 'DP-9, RV-6, RV-8',
      steps: [page(390, { record: 'bad-link' })],
      expect: { text: ['Jobs'], unsafeLinks: 0, saysNotAllowed: 2, matchers: { text: 'deep-equal' } },
      observeVia: ['text', 'unsafeLinks', 'saysNotAllowed'],
    },
    {
      id: 'detail-panel/words/reader-message-shown-as-text', contract, description: 'DP-9, RV-10',
      steps: [page(390, { record: 'refused' })],
      expect: { text: ['<em>Sign in</em> first.'], noElementFromText: ['em'], matchers: { text: 'deep-equal', noElementFromText: 'deep-equal' } },
      observeVia: ['text', 'noElementFromText'],
    },
    {
      id: 'detail-panel/words/other-error-message-not-shown', contract, description: 'DP-9',
      steps: [page(390, { record: 'broken' })],
      expect: { noText: ['secret at line 3'], stillLoading: false, matchers: { noText: 'deep-equal' } },
      observeVia: ['noText', 'stillLoading'],
    },
    {
      id: 'detail-panel/words/no-such-record', contract, description: 'DP-9',
      steps: [page(390, { record: 'nobody' })],
      expect: { saysNotThere: true, stillLoading: false },
      observeVia: ['saysNotThere', 'stillLoading'],
    },
    {
      id: 'detail-panel/words/list-usable-after-no-such-record', contract, description: 'DP-9',
      steps: [page(390, { record: 'nobody' }), close('Close'), choose('1')],
      expect: { shown: '1', addressRecord: '1' },
      observeVia: ['shown', 'addressRecord'],
    },
    {
      id: 'detail-panel/keyboard/pane', contract, description: 'DP-5, DP-8',
      steps: [page(1400), choose('2', 'Enter'), close('Escape')],
      expect: { shown: null, focusOn: 'row:2' },
      observeVia: ['shown', 'focusOn'],
    },
    {
      id: 'detail-panel/keyboard/drawer', contract, description: 'DP-8',
      steps: [page(900), choose('2', 'Enter'), { do: 'tab', times: 20 }, close('Close-by-keyboard')],
      expect: { focusBehind: false, shown: null, focusOn: 'row:2' },
      observeVia: ['focusBehind', 'shown', 'focusOn'],
    },
    {
      id: 'detail-panel/keyboard/sheet', contract, description: 'DP-8',
      steps: [page(390), choose('2', 'Enter'), { do: 'tab', times: 20 }, close('Close-by-keyboard')],
      expect: { focusBehind: false, shown: null, focusOn: 'row:2' },
      observeVia: ['focusBehind', 'shown', 'focusOn'],
    },
  ],
};
