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
      id: 'detail-panel/back/sheet-closes-at-the-same-place', contract, description: 'D1; DP-4, DP-8',
      steps: [page(390), choose('14'), back],
      expect: { shown: null, addressRecord: null, listPlace: 'same', focusOn: 'row:14' },
      observeVia: ['shown', 'addressRecord', 'listPlace', 'focusOn'],
    },
    {
      id: 'detail-panel/history/one-back-after-several-rows', contract, description: 'D2; DP-4',
      steps: [page(1400), choose('1'), choose('2'), choose('3'), back],
      expect: { shown: null, currentRow: null, addressRecord: null, onPageBefore: false },
      observeVia: ['shown', 'currentRow', 'addressRecord', 'onPageBefore'],
    },
    {
      id: 'detail-panel/history/back-from-a-link-inside-sheet', contract, description: 'D3; DP-4',
      steps: [page(390), choose('4'), follow, back],
      expect: { shown: '4', addressRecord: '4', form: 'sheet' },
      observeVia: ['shown', 'addressRecord', 'form'],
    },
    {
      id: 'detail-panel/history/back-from-a-link-inside-pane', contract, description: 'D3; DP-4',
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
      id: 'detail-panel/opening/sheet-takes-the-focus-to-the-title', contract, description: 'D10; DP-8',
      steps: [page(390), choose('2')],
      expect: { shown: '2', focusOn: 'title' },
      observeVia: ['shown', 'focusOn'],
    },
    {
      id: 'detail-panel/closing/close-leaves-no-step', contract, description: 'D4; DP-5',
      steps: [page(390), choose('2'), follow, close('Close'), back],
      expect: { onPageBefore: true },
      observeVia: ['onPageBefore'],
    },
    {
      id: 'detail-panel/closing/escape-leaves-no-step', contract, description: 'D4; DP-5',
      steps: [page(390), choose('2'), follow, close('Escape'), back],
      expect: { onPageBefore: true },
      observeVia: ['onPageBefore'],
    },
    {
      id: 'detail-panel/closing/press-beside-leaves-no-step', contract, description: 'D4; DP-5',
      steps: [page(390), choose('2'), follow, close('beside'), back],
      expect: { onPageBefore: true },
      observeVia: ['onPageBefore'],
    },
    {
      id: 'detail-panel/closing/focus-returns-to-the-row-came-from', contract, description: 'D4; DP-8',
      steps: [page(390), choose('2'), follow, close('Close')],
      expect: { shown: null, addressRecord: null, focusOn: 'row:2' },
      observeVia: ['shown', 'addressRecord', 'focusOn'],
    },
    {
      id: 'detail-panel/address/close-from-a-shared-address', contract, description: 'D5; DP-5, DP-8',
      steps: [page(390, { record: '7' }), close('Close')],
      expect: { shown: null, addressRecord: null, onPageBefore: false, stepsAdded: 0, focusOn: 'row:7' },
      observeVia: ['shown', 'addressRecord', 'onPageBefore', 'stepsAdded', 'focusOn'],
    },
    {
      id: 'detail-panel/address/close-after-a-link-from-a-shared-address', contract, description: 'D5; DP-5',
      steps: [page(390, { record: '7' }), follow, close('Close')],
      expect: { shown: null, addressRecord: null, onPageBefore: false },
      observeVia: ['shown', 'addressRecord', 'onPageBefore'],
    },
    {
      id: 'detail-panel/size/widen-keeps-the-record', contract, description: 'D7; DP-2',
      steps: [page(390), choose('6'), resize(1400)],
      expect: { shown: '6', form: 'pane', stepsAdded: 1 },
      observeVia: ['shown', 'form', 'stepsAdded'],
    },
    {
      id: 'detail-panel/size/widen-and-narrow-keeps-the-record', contract, description: 'D7; DP-2',
      steps: [page(390), choose('6'), resize(1400), resize(390)],
      expect: { shown: '6', form: 'sheet', stepsAdded: 1 },
      observeVia: ['shown', 'form', 'stepsAdded'],
    },
    {
      id: 'detail-panel/small/large-text-on-a-narrow-screen', contract, description: 'D8; DP-12',
      steps: [page(320, { textSize: 200 }), choose('1')],
      expect: { closeInSight: true, sideScroll: false, cutOff: false },
      observeVia: ['closeInSight', 'sideScroll', 'cutOff'],
    },
    {
      id: 'detail-panel/words/no-such-record', contract, description: 'D9; DP-9',
      steps: [page(390, { record: 'nobody' })],
      expect: { saysNotThere: true, stillLoading: false },
      observeVia: ['saysNotThere', 'stillLoading'],
    },
    {
      id: 'detail-panel/words/list-usable-after-no-such-record', contract, description: 'D9; DP-9',
      steps: [page(390, { record: 'nobody' }), close('Close'), choose('1')],
      expect: { shown: '1', addressRecord: '1' },
      observeVia: ['shown', 'addressRecord'],
    },
    {
      id: 'detail-panel/keyboard/pane', contract, description: 'D10; DP-5, DP-8',
      steps: [page(1400), choose('2', 'Enter'), close('Escape')],
      expect: { shown: null, focusOn: 'row:2' },
      observeVia: ['shown', 'focusOn'],
    },
    {
      id: 'detail-panel/keyboard/drawer', contract, description: 'D10; DP-8',
      steps: [page(900), choose('2', 'Enter'), { do: 'tab', times: 20 }, close('Close-by-keyboard')],
      expect: { focusBehind: false, shown: null, focusOn: 'row:2' },
      observeVia: ['focusBehind', 'shown', 'focusOn'],
    },
    {
      id: 'detail-panel/keyboard/sheet', contract, description: 'D10; DP-8',
      steps: [page(390), choose('2', 'Enter'), { do: 'tab', times: 20 }, close('Close-by-keyboard')],
      expect: { focusBehind: false, shown: null, focusOn: 'row:2' },
      observeVia: ['focusBehind', 'shown', 'focusOn'],
    },
  ],
};
