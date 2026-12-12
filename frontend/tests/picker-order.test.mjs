import assert from 'node:assert/strict';
import test from 'node:test';

import { createSelectionHistory, remapPickerGroups } from '../src/picker-state.js';

test('undo restores the explicit asset order overridden by a source reorder', () => {
  const a = { path: '/experiment/a', label: 'a', kind: 'directory' };
  const b = { path: '/experiment/b', label: 'b', kind: 'directory' };
  const originalOrder = ['/experiment/b/02.png', '/experiment/a/01.png'];
  const before = { sources: [a, b], imageOrder: [...originalOrder] };
  const after = { sources: [b, a], imageOrder: [] };
  const history = createSelectionHistory();

  assert.equal(history.record(before, after), true);
  assert.equal(history.record(after, after), false);
  before.imageOrder.reverse();
  const restored = history.undo(after);
  assert.deepEqual(restored, { sources: [a, b], imageOrder: originalOrder });
  assert.deepEqual(history.redo(restored), after);
});

test('a selection mutation preserves an unchanged explicit asset order', () => {
  const image = { path: '/experiment/a.png', label: 'a.png', kind: 'image' };
  const before = { sources: [image], imageOrder: [image.path] };
  const after = { sources: [], imageOrder: [image.path] };
  const history = createSelectionHistory();
  assert.equal(history.record(before, after), true);
  assert.deepEqual(history.undo(after), before);
});

test('active and destination indices follow identity even with duplicate group titles', () => {
  const left = { label: 'Same', rules: [] }, right = { label: 'Same', rules: [] };
  const third = { label: 'Next', rules: [] };
  assert.deepEqual(remapPickerGroups([left, right, third], [right, third, left], 0, '1'), { active: 2, target: '0' });
  assert.deepEqual(remapPickerGroups([left, right], [right, left], 1, 'new'), { active: 0, target: 'new' });
});
