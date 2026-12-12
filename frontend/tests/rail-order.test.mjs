import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { makeViewState, slotAssets, videoOccurrenceKeys } from '../src/state.js';

const transpile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
}).outputText;
const url = source => 'data:text/javascript;base64,' + Buffer.from(transpile(source)).toString('base64');
const drag = url(readFileSync(new URL('../src/rail_drag.ts', import.meta.url), 'utf8'));
const order = readFileSync(new URL('../src/rail-order.ts', import.meta.url), 'utf8')
  .replace("from './rail_drag'", "from '" + drag + "'")
  .replace("from './state.js'", "from '" + new URL('../src/state.js', import.meta.url).href + "'");
const { orderRail, reorderedPanels } = await import(url(order));
const cell = index => ({ kind: 'asset', index });
const row = index => ({ kind: 'group', index });
const group = (label, ...images) => ({ label, images });
const comparison = (images, groups, media_kind = 'image') => ({
  images: groups ? groups.flatMap(group => group.images) : images, groups, media_kind,
  assets: Object.fromEntries((images ?? groups.flatMap(group => group.images)).map(id => [id,{ name: id }])),
});
const view = values => ({ ...makeViewState(), layout: '2x2', ...values });

test('center drop follows the naturally sorted strip and exchanges exactly two visible items', () => {
  const input = comparison(['d4','d2','d1','d3']);
  const state = view({ natural_sort: true });
  const result = orderRail(input, state, cell(3), cell(1), 'swap');
  assert.deepEqual(result.comparison.images, ['d1','d4','d3','d2']);
  assert.deepEqual(result.slots, [0,3,2,1]);
  assert.deepEqual(input.images, ['d4','d2','d1','d3']);
  const panels = [{ rotation: 0 }, { rotation: 1 }, { rotation: 2 }, { rotation: 3, exposure: 2, gamma: 1.3 }];
  assert.equal(reorderedPanels(panels, result.slots)[1], panels[3]);
});

test('within one group only the current page moves and group-list drag preserves its subpage', () => {
  const input = comparison(undefined, [group('B','b1','b2','b3','b4','b5','b6'), group('A','a1','a2')]);
  const state = view({ grouping: 'within', natural_sort: true, group_index: 2 });
  const local = orderRail(input, state, cell(1), cell(0), 'swap');
  assert.deepEqual(local.comparison.groups.map(g => g.images), [['a1','a2'],['b1','b2','b3','b4','b6','b5']]);
  assert.equal(local.pageFor(2), 2);
  assert.deepEqual(slotAssets(local.comparison,{...state,natural_sort:false}), ['b6','b5']);
  const reordered = orderRail(input, state, row(0), row(1), 'before');
  assert.equal(reordered.pageFor(2), 1);
  assert.deepEqual(reordered.slots, [0,1]);
  assert.deepEqual(reordered.comparison.groups.map(g => g.label), ['B','A']);
});

test('aligned thumbnails move whole methods and preserve independent offsets across pages', () => {
  const input = comparison(undefined, [group('A','same','same'), group('B','b'), group('C','same','c')], 'video');
  const keys = videoOccurrenceKeys(input);
  const state = view({ video_frame: 7, video_offsets: { [keys[0][0]]:-2, [keys[0][1]]:3, [keys[2][0]]:1, same:5 } });
  const result = orderRail(input, state, cell(2), cell(0), 'swap');
  assert.deepEqual(result.comparison.groups.map(g=>g.label), ['C','B','A']);
  assert.deepEqual(result.slots, [2,1,0]);
  const moved = videoOccurrenceKeys(result.comparison);
  assert.equal(result.videoOffsets[moved[0][0]], 1);
  assert.equal(result.videoOffsets[moved[2][0]], -2);
  assert.equal(result.videoOffsets[moved[2][1]], 3);
  assert.equal(result.videoOffsets.same, 5);
});
